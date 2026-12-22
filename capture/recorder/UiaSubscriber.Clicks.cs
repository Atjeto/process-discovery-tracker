// The click itself (contract C32, ADR-0034): what was under the pointer when
// the button went down, read before the program answers. UI Automation's own
// events say that a control was used, when the program raises them; a tile, a
// link or a grid cell that raises none was lost, and an event says neither the
// column, nor the row, nor what the field is called on the screen. So every
// press is read, and then either joins the event it caused, or, when none
// came, is written itself ("seen_by": "pointer").
//
// One press is one act: an event within a moment of a press uses it up, also
// when it names another element (a list row for the cell in it).

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Windows.Automation;

namespace Pdt.Recorder;

/// <summary>What opened a list: the field or the cell pressed before the choice in it. <c>Typed</c>: a text box, which is filled in by typing.</summary>
internal sealed record Opener(string Label, string Row, Box Rect, int Pid, DateTime At, bool Typed = false);

/// <summary>The pure rules of joining a press with an event.</summary>
internal static class PressRules {
    internal static readonly TimeSpan OneAct = TimeSpan.FromMilliseconds(1200);
    internal static readonly TimeSpan Late = TimeSpan.FromSeconds(4);
    internal static readonly TimeSpan ListOpen = TimeSpan.FromSeconds(30);
    internal const int SlipPx = 12;

    internal enum Join { None, Uses, Same, Written }

    /// <summary>
    /// What a press is to an event that arrives <paramref name="after"/> it:
    /// the same control (its words go on the event), the act that caused it
    /// (used up), nothing, or already written because the program answered late.
    /// </summary>
    internal static Join Of(bool same, bool written, TimeSpan after, string kind) {
        if (after > Late) return Join.None;
        if (same) return written && kind == "invoked" ? Join.Written : Join.Same;
        return after <= OneAct ? Join.Uses : Join.None;
    }

    /// <summary>Whether the pointer let go where it pressed: a longer way is a drag or marked text.</summary>
    internal static bool IsClick(int x1, int y1, int x2, int y2) =>
        Math.Abs(x1 - x2) <= SlipPx && Math.Abs(y1 - y2) <= SlipPx;

    /// <summary>
    /// The field a choice was made for: the one whose press opened the list,
    /// when the choice is right under or over it, in the same program, soon
    /// after. Null when the choice stands for itself.
    /// </summary>
    internal static Opener? ChosenFor(Opener? opener, int pid, string type, string name, Box? choice, DateTime at) {
        if (opener == null || opener.Label.Length == 0 || opener.Pid != pid || choice is not { } c) return null;
        if (at - opener.At > ListOpen || at < opener.At) return null;
        var o = opener.Rect;
        var beside = c.X < o.Right + 40 && c.Right > o.X - 40;
        var near = c.Y >= o.Y - 600 && c.Y <= o.Bottom + 600 && !(c.Y < o.Bottom - 2 && c.Bottom > o.Y + 2);
        return beside && near && MayBeEntry(opener, type, name, c) ? opener : null;
    }

    // A form's own buttons, check boxes and tabs stand under its fields too:
    // only what a list is made of can be a choice in one. A calendar's days
    // are buttons named by their number, and a list a page draws itself is
    // made of plain elements, which start where the field does.
    private static bool MayBeEntry(Opener opener, string type, string name, Box c) => type switch {
        "ListItem" or "MenuItem" => true,
        "Button" => name.Length is 1 or 2 && name.All(char.IsAsciiDigit),
        "Group" or "Custom" or "Text" or "DataItem" => !opener.Typed && Math.Abs(c.X - opener.Rect.X) <= 40,
        _ => false,
    };
}

public sealed partial class UiaSubscriber {
    /// <summary>One press of the button, and what was read under it.</summary>
    private sealed class Press {
        internal int X, Y;
        internal DateTime At;
        internal long Id => new DateTimeOffset(At).ToUnixTimeMilliseconds();
        internal readonly ManualResetEventSlim Read = new(false);
        internal InteractionLine? Line;               // the event it would be
        internal SeenRole Role;
        internal string Name = "";
        internal List<ElementInfo> Elements = new();  // the control, what was hit in it, what it is in
        internal Dictionary<string, object?> Words = new();
        internal bool Writable;
        internal bool Used, Written;
        internal bool? Clicked;                       // null while the button is down
        internal Timer? Settle;
    }

    private const int SettleMs = 900;
    private static readonly TimeSpan WordsKept = TimeSpan.FromSeconds(30);

    private readonly object _pressLock = new();
    private readonly BlockingCollection<Press> _pressQueue = new(boundedCapacity: 64);
    private Press? _press;
    private Opener? _opener;
    private ButtonWatch? _button;
    private Thread? _pressThread;
    private readonly PressShots? _shots;
    private readonly Func<bool> _isPaused;
    private readonly ConcurrentDictionary<string, (Dictionary<string, object?> words, DateTime at)> _fieldWords = new();

    /// <summary>False when the settings turn the reading of clicks off (interactions.read_clicks), and in a check that hands its presses in (OnPressed).</summary>
    internal bool WatchesButton { get; init; } = true;

    private void StartClicks() {
        _pressThread = new Thread(PressLoop) { IsBackground = true, Name = "pdt-press" };
        _pressThread.SetApartmentState(ApartmentState.MTA);
        _pressThread.Start();
        if (!WatchesButton) return;
        _button = new ButtonWatch(OnPressed, OnReleased);
        _button.Start();
    }

    private void StopClicks() {
        _button?.Dispose();
        _button = null;
        Press? last;
        lock (_pressLock) { last = _press; }
        // The recording ends on a click as often as not: it is written now.
        if (last != null) { last.Read.Wait(300); SettlePress(last, force: true); }
        _pressQueue.CompleteAdding();
        try { _pressThread?.Join(300); } catch { }
        _shots?.Wait(TimeSpan.FromMilliseconds(1000));
    }

    /// <summary>The button went down at a point (the watching thread; internal for the live check, which has no hand).</summary>
    internal void OnPressed(int x, int y, DateTime at) {
        if (_isPaused()) return;
        var press = new Press { X = x, Y = y, At = at };
        Press? before;
        lock (_pressLock) { before = _press; _press = press; }
        if (before != null) SettleNow(before);
        if (!_pressQueue.TryAdd(press)) press.Read.Set();
    }

    internal void OnReleased(int x, int y, DateTime at) {
        lock (_pressLock) {
            if (_press is { Clicked: null } p) p.Clicked = PressRules.IsClick(p.X, p.Y, x, y);
        }
    }

    private void PressLoop() {
        try {
            foreach (var press in _pressQueue.GetConsumingEnumerable()) {
                try { ReadPress(press); }
                catch (Exception ex) { Interlocked.Increment(ref _errors); Console.Error.WriteLine($"click not read: {ex.Message}"); }
                finally {
                    press.Read.Set();
                    press.Settle = new Timer(_ => SettlePress(press, force: false), null, SettleMs, Timeout.Infinite);
                }
            }
        } catch { /* the queue ended while stopping */ }
    }

    private void ReadPress(Press press) {
        var hit = UiaSeen.At(press.X, press.Y);
        if (hit == null) return;
        var pid = hit.Element.Current.ProcessId;
        var program = ProcessNameOf(pid);
        if (IsHostProcess(program, _hostProcess)) return;
        var window = NativeMethods.WindowBoxAt(press.X, press.Y);
        var seen = ControlSight.Find(hit, window);
        if (seen == null) { lock (_pressLock) { _opener = null; } return; }
        press.Role = seen.Role;
        // The picture first: the page may be gone a tenth of a second after the button comes up.
        if (seen.Role == SeenRole.Commit) _shots?.Take(press.Id, press.X, press.Y, window, seen.Element.Rect);

        var el = ((UiaSeen)seen.Element).Element;
        var line = BuildEvent("invoked", el, null);
        if (line == null) return;
        var words = WordsOf(seen);
        words["press"] = press.Id;
        press.Name = Str(words, "name") is { Length: > 0 } better ? better : ControlSight.Clean(seen.Element.Name);

        var info = Describe(el);
        if (info != null) press.Elements.Add(info);
        if (!ReferenceEquals(hit, seen.Element) && Describe(hit.Element) is { } inner) press.Elements.Add(inner);
        // A click in a cell selects its row: that event is this click's.
        if (seen.Role == SeenRole.Cell && seen.Element.Parent is UiaSeen outer && Describe(outer.Element) is { } around) press.Elements.Add(around);

        lock (_pressLock) {
            var column = Str(words, "column");
            var own = seen.Role is SeenRole.Choice or SeenRole.Commit && column.Length == 0
                ? PressRules.ChosenFor(_opener, pid, seen.Element.Type, press.Name, seen.Element.Rect, press.At) : null;
            if (own != null) {
                words["chosen_for"] = own.Label;
                if (own.Row.Length > 0) words["row"] = own.Row;
            } else {
                var label = column.Length > 0 ? column : seen.Role == SeenRole.Field ? press.Name : "";
                _opener = label.Length > 0 && seen.Role is SeenRole.Field or SeenRole.Cell && seen.Element.Rect is { } r
                    ? new Opener(label, Str(words, "row"), r, pid, press.At, seen.Element.Type == "Edit") : null;
            }
        }
        press.Words = words;
        Apply(line.Data, words);
        line.At = press.Id;
        press.Line = line;
        press.Writable = seen.Role != SeenRole.Field && press.Name.Length > 0 && !IsShell(pid) && !IsBrowserFrame(line.Data, words);
        if (seen.Role == SeenRole.Field) {
            if (info != null) _fieldWords[WordsKey(info)] = (words, press.At);
        } else {
            // What was typed before this click is written before it.
            _values.Flush(k => !k.StartsWith(NavKeyPrefix, StringComparison.Ordinal));
        }
    }

    // The browser's own buttons (back, a tab) are not on a page.
    private static bool IsBrowserFrame(Dictionary<string, object?> data, Dictionary<string, object?> words) =>
        Str(data, "framework_id") == "Chrome" && Str(words, "url").Length == 0 && Str(data, "class_name").Length > 0
        && Str(data, "automation_id").Length == 0;

    // The next press ends the wait for the one before it.
    private void SettleNow(Press press) =>
        ThreadPool.QueueUserWorkItem(_ => { press.Read.Wait(500); SettlePress(press, force: true); });

    private void SettlePress(Press press, bool force) {
        lock (_pressLock) {
            if (press.Used || press.Written || press.Line == null || !press.Writable) return;
            if (press.Clicked == null && !force) {
                // Still held down: looked at again when it may have come up.
                press.Settle?.Change(SettleMs, Timeout.Infinite);
                return;
            }
            if (press.Clicked == false) return;       // a drag
            press.Written = true;
            press.Line.Data["seen_by"] = "pointer";
        }
        // The second press of a double click is the first one's.
        if (IsSecondPress(press)) return;
        _values.Emit(press.Line);
    }

    private (string name, List<ElementInfo> elements, DateTime at)? _lastWritten;

    private bool IsSecondPress(Press press) {
        lock (_pressLock) {
            var again = _lastWritten is { } l && press.At > l.at && press.At - l.at < TimeSpan.FromMilliseconds(600)
                && l.name == press.Name && press.Elements.Count > 0 && l.elements.Any(e => IntentGate.Same(e, press.Elements[0]));
            _lastWritten = (press.Name, press.Elements, press.At);
            return again;
        }
    }

    /// <summary>
    /// Join a click, a choice or a toggle the program reported with the press
    /// that made it, and put the control's words on it. False when that press
    /// is already written: the program answered late.
    /// </summary>
    private bool JoinPress(string kind, AutomationElement el, ElementInfo? info, InteractionLine built) {
        Press? press;
        lock (_pressLock) { press = _press; }
        if (press != null) {
            if (DateTime.UtcNow - press.At <= PressRules.OneAct) press.Read.Wait(200);
            var same = info != null && press.Elements.Any(e => IntentGate.Same(e, info));
            lock (_pressLock) {
                switch (PressRules.Of(same, press.Written, DateTime.UtcNow - press.At, kind)) {
                    case PressRules.Join.Written: return false;
                    case PressRules.Join.Same:
                        press.Used = true;
                        Apply(built.Data, press.Words);
                        return true;
                    case PressRules.Join.Uses: press.Used = true; break;
                }
            }
        }
        // A key did it, or another element answered: it says its own words.
        if (UiaSeen.From(el) is { } seen && ControlSight.Find(seen, null) is { } found && ReferenceEquals(found.Element, seen)) {
            Apply(built.Data, WordsOf(found));
        }
        return true;
    }

    /// <summary>A value came from a press on it (an entry of a drop-down list): one act, written as the value.</summary>
    private void UsePressFor(string? value) {
        lock (_pressLock) {
            if (_press is { Used: false, Written: false } p && DateTime.UtcNow - p.At <= PressRules.OneAct
                && (value == null || (p.Role == SeenRole.Choice && p.Name == value))) p.Used = true;
        }
    }

    /// <summary>The words of a field the user fills in, read when its first value comes and kept while they type.</summary>
    private void ApplyFieldWords(AutomationElement el, ElementInfo info, InteractionLine built) {
        var key = WordsKey(info);
        if (!_fieldWords.TryGetValue(key, out var kept) || DateTime.UtcNow - kept.at > WordsKept) {
            var words = new Dictionary<string, object?>();
            if (UiaSeen.From(el) is { } seen) {
                var role = seen.Type is "DataItem" ? SeenRole.Cell : SeenRole.Field;
                words = WordsOf(new Seen(seen, role));
            }
            if (_fieldWords.Count > 500) _fieldWords.Clear();
            kept = (words, DateTime.UtcNow);
            _fieldWords[key] = kept;
        }
        Apply(built.Data, kept.words);
        built.Data.Remove("press");
    }

    private static string WordsKey(ElementInfo i) => $"{i.Pid}|{i.RuntimeId}|{i.AutomationId}|{i.Name}";

    /// <summary>The words of a control, as the event's fields (contract C32); a word that is not there has no field.</summary>
    private static Dictionary<string, object?> WordsOf(Seen seen) {
        var d = new Dictionary<string, object?>();
        void Put(string key, string value) { if (value.Length > 0) d[key] = value; }
        var name = ControlSight.NameOf(seen);
        if (name.From.Length > 0) { Put("name", name.Name); Put("name_from", name.From); Put("hint", name.Hint); }
        if (ControlSight.CellAround(seen.Element) is { } cell) { Put("column", cell.Column); Put("row", cell.Row); }
        if (seen.Element.Rect is { } r) d["rect"] = r.ToArray();
        Put("url", ControlSight.PageOf(seen.Element));
        return d;
    }

    private static void Apply(Dictionary<string, object?> data, Dictionary<string, object?> words) {
        foreach (var (key, value) in words) data[key] = value;
        if (!words.ContainsKey("name_from")) return;
        if (Str(data, "kind") == "selection_changed" && Str(data, "selected_value").Trim().Length == 0) data["selected_value"] = data["name"];
        if (Str(data, "identity_source") is not ("class_name" or "none")) return;
        data["identity_source"] = "name";
        data["confidence"] = ComputeConfidence("name", Str(data, "framework"));
    }

    private static string Str(Dictionary<string, object?> d, string key) => d.TryGetValue(key, out var v) && v is string s ? s : "";
}
