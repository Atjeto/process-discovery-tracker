// What a click was on, in the words a person would use (contract C32,
// ADR-0034). UI Automation names a control by its own name, which is empty
// for many web fields and tiles, and the hint inside the box for others
// ("MM-DD-YYYY"). The words are on the screen all the same: in front of the
// field, inside the tile, at the head of the column. This class finds them.
//
// Pure rules over ISeen (one element and its neighbours), so they are tested
// without a screen; UiaSeen reads the live elements.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Pdt.Recorder;

/// <summary>A rectangle on the screen, in physical pixels.</summary>
internal readonly record struct Box(int X, int Y, int W, int H) {
    public int Right => X + W;
    public int Bottom => Y + H;
    public long Area => (long)W * H;
    public int[] ToArray() => new[] { X, Y, W, H };
}

/// <summary>The cell of a grid an element is: its column's heading and its row's name ("" when the grid tells neither).</summary>
internal sealed record CellPlace(string Column, string Row);

/// <summary>One element of the screen, as far as the rules read it.</summary>
internal interface ISeen {
    string Type { get; }
    string Name { get; }
    string Help { get; }
    /// <summary>The name of the element that labels this one, "" when none is declared.</summary>
    string LabelledBy { get; }
    /// <summary>Its value, read for a page (its address) only.</summary>
    string PageAddress { get; }
    Box? Rect { get; }
    bool CanInvoke { get; }
    CellPlace? Cell { get; }
    ISeen? Parent { get; }
    ISeen? Previous { get; }
    /// <summary>The words shown inside it, in order (a few are enough).</summary>
    IEnumerable<string> TextInside { get; }
}

/// <summary>What a pressed control does for the process.</summary>
internal enum SeenRole {
    /// <summary>A button, a link, a menu command, a tile: it may end a step, and the screen as it was is worth a picture.</summary>
    Commit,
    /// <summary>An entry of a list, a tab, a check box, a branch of a tree.</summary>
    Choice,
    /// <summary>A cell of a grid.</summary>
    Cell,
    /// <summary>A field the user is about to fill in: no act yet.</summary>
    Field,
}

internal sealed record Seen(ISeen Element, SeenRole Role);

/// <summary>A control's words: its name, where they were found ("" its own name) and the hint they stand in for.</summary>
internal sealed record SeenName(string Name, string From, string Hint);

internal static class ControlSight {
    internal const string FromLabel = "label";    // the element the page says labels it
    internal const string FromBeside = "beside";  // the text in front of it, or over it
    internal const string FromInside = "inside";  // the text on it

    private const int LevelsUp = 4;       // from the element hit to the control it is part of
    private const int LabelMax = 40;      // a longer text beside a field is a sentence of help
    private const int InsideMax = 60;
    private const int CellMax = 80;

    private static readonly HashSet<string> CommitTypes = new(StringComparer.Ordinal) {
        "Button", "SplitButton", "MenuItem", "Hyperlink" };
    private static readonly HashSet<string> ChoiceTypes = new(StringComparer.Ordinal) {
        "ListItem", "TreeItem", "TabItem", "CheckBox", "RadioButton" };
    private static readonly HashSet<string> FieldTypes = new(StringComparer.Ordinal) {
        "Edit", "ComboBox", "Spinner", "Slider" };
    // What a clickable tile, card or icon of a web page reads as.
    private static readonly HashSet<string> TileTypes = new(StringComparer.Ordinal) {
        "Group", "Custom", "Image", "Text", "DataItem" };
    private static readonly HashSet<string> EndTypes = new(StringComparer.Ordinal) {
        "Document", "Window", "Pane", "TitleBar", "ScrollBar", "Thumb", "Menu", "MenuBar", "ToolBar" };

    /// <summary>
    /// The control the element under the pointer is, or is part of: the words
    /// on a button are not the button. Null for a click on nothing (a page's
    /// background, a window's frame). A plain element counts when it can be
    /// invoked and is the size of a tile: a page that listens for clicks on
    /// its whole body makes the body invokable too. <paramref name="window"/>:
    /// the window it is in.
    /// </summary>
    internal static Seen? Find(ISeen? hit, Box? window) {
        var node = hit;
        for (var i = 0; i <= LevelsUp && node != null; i++, node = node.Parent) {
            var type = node.Type;
            if (CommitTypes.Contains(type)) return new Seen(node, SeenRole.Commit);
            if (ChoiceTypes.Contains(type)) return new Seen(node, SeenRole.Choice);
            if (FieldTypes.Contains(type)) return new Seen(node, SeenRole.Field);
            if (node.Cell != null) return new Seen(node, SeenRole.Cell);
            if (TileTypes.Contains(type) && IsTile(node, window)) return new Seen(node, SeenRole.Commit);
            if (EndTypes.Contains(type)) return null;
        }
        return null;
    }

    private static bool IsTile(ISeen node, Box? window) {
        if (!node.CanInvoke || node.Rect is not { } r || r.Area <= 0) return false;
        return window is not { } w || w.Area <= 0 || r.Area * 6 <= w.Area;
    }

    /// <summary>
    /// The control's words. Its own name, unless that is empty or only the
    /// hint written in the box; then the element that labels it, the text on
    /// it (a tile, a button) or the text beside it (a field). A hint with
    /// nothing better stays the name.
    /// </summary>
    internal static SeenName NameOf(Seen seen) {
        var el = seen.Element;
        var own = Clean(el.Name);
        var field = seen.Role == SeenRole.Field;
        var hint = field && own.Length > 0 && IsHint(own, Clean(el.Help));
        if (own.Length > 0 && !hint) return new SeenName(own, "", "");
        var kept = hint ? own : "";
        if (field) {
            var label = AsLabel(el.LabelledBy);
            if (label.Length > 0 && label != own) return new SeenName(label, FromLabel, kept);
            var beside = Beside(el);
            if (beside.Length > 0 && beside != own) return new SeenName(beside, FromBeside, kept);
            return new SeenName(own, "", "");
        }
        var inside = Inside(el);
        if (inside.Length > 0) return new SeenName(inside, FromInside, "");
        var help = Clean(el.Help);
        return help.Length is > 0 and <= InsideMax ? new SeenName(help, FromLabel, "") : new SeenName("", "", "");
    }

    // A date's format says how to type it, never what it is.
    private static readonly Regex DateFormat = new(@"^[dmyhs]{1,4}(?:[-/.: ]+[dmyhs]{1,4}){1,5}$", RegexOptions.IgnoreCase);

    /// <summary>Whether a field's own name is the hint shown inside it: a web page repeats it as the help text.</summary>
    internal static bool IsHint(string name, string help) =>
        DateFormat.IsMatch(name) || (help.Length > 0 && string.Equals(name, help, StringComparison.Ordinal));

    /// <summary>
    /// The text in front of a field, or right over it. The nearest element
    /// before it is asked, then the one before its group, twice up.
    /// </summary>
    internal static string Beside(ISeen field) {
        if (field.Rect is not { } at) return "";
        ISeen? node = field;
        for (var up = 0; up < 3 && node != null; up++) {
            var before = node.Previous;
            for (var i = 0; i < 3 && before != null; i++, before = before.Previous) {
                // Past another field or a button, the words are that one's.
                if (FieldTypes.Contains(before.Type) || CommitTypes.Contains(before.Type)) break;
                var words = AsLabel(before.Type == "Text" ? before.Name : Inside(before));
                if (words.Length == 0) continue;
                return before.Rect is { } r && IsBeside(r, at) ? words : "";
            }
            if (before != null) return "";
            node = node.Parent;
            if (node == null || EndTypes.Contains(node.Type) || node.Cell != null) return "";
        }
        return "";
    }

    internal static bool IsBeside(Box label, Box field) {
        var overlap = Math.Min(label.Bottom, field.Bottom) - Math.Max(label.Y, field.Y);
        var inFront = overlap * 2 >= Math.Min(label.H, field.H)
            && label.X < field.X && field.X - label.Right is >= -8 and <= 320;
        var over = field.Y - label.Bottom is >= -6 and <= 28
            && label.X < field.Right && label.X - field.X is >= -60 and <= 60;
        return inFront || over;
    }

    // The first words on an element, a tile's title: "Orders", not "Orders 12 open".
    private static string Inside(ISeen el) {
        foreach (var t in el.TextInside) {
            var words = Clean(t);
            if (words.Length is > 0 and <= InsideMax && words.Any(char.IsLetter)) return words;
        }
        return "";
    }

    // A label's words without the marks around them ("Due date: *").
    private static string AsLabel(string? text) {
        var words = Clean(text).Trim(' ', ':', '*', '\u2022').Trim();
        return words.Length is > 0 and <= LabelMax && words.Any(char.IsLetter) ? words : "";
    }

    /// <summary>The cell an element is or is in (a link or a field inside a cell), or null.</summary>
    internal static CellPlace? CellAround(ISeen el) {
        ISeen? node = el;
        for (var i = 0; i <= 3 && node != null && !EndTypes.Contains(node.Type); i++, node = node.Parent) {
            if (node.Cell is { } c) {
                var column = Clean(c.Column);
                var row = Clean(c.Row);
                return new CellPlace(column.Length <= LabelMax ? column : "", row.Length <= CellMax ? row : "");
            }
        }
        return null;
    }

    /// <summary>The address of the page an element is on, without what follows the page itself; "" outside a page.</summary>
    internal static string PageOf(ISeen el) {
        ISeen? node = el;
        for (var i = 0; i < 40 && node != null; i++, node = node.Parent) {
            if (node.Type == "Document") return CleanAddress(node.PageAddress);
            if (node.Type == "Window") return "";
        }
        return "";
    }

    /// <summary>
    /// The site and the page of an address: never its query, its fragment or a
    /// user name in it, which hold what was searched for and sign-in keys.
    /// "" for anything but a web address.
    /// </summary>
    internal static string CleanAddress(string? address) {
        if (string.IsNullOrWhiteSpace(address) || !Uri.TryCreate(address.Trim(), UriKind.Absolute, out var u)) return "";
        if (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps) return "";
        var clean = u.GetComponents(UriComponents.SchemeAndServer | UriComponents.Path, UriFormat.UriEscaped);
        return clean.Length <= 300 ? clean : clean[..300];
    }

    // Excel says a cell's column as a letter; the sheet's first row says what is in it.
    internal static string HeadingOf(string? firstRow) {
        var words = Clean(firstRow);
        return words.Length is > 0 and <= LabelMax && words.Any(char.IsLetter) ? words : "";
    }

    private static readonly Regex FormsCell = new(@"^(.+) Row (\d+)$");

    /// <summary>The column of a Windows Forms grid's cell, whose name is "Status Row 0"; "" for any other name.</summary>
    internal static string FormsColumn(string? name, string? help) {
        if (help == null || !help.StartsWith("DataGridView", StringComparison.Ordinal)) return "";
        var m = FormsCell.Match(name ?? "");
        return m.Success ? m.Groups[1].Value : "";
    }

    private static readonly Regex Blank = new(@"\s+");
    internal static string Clean(string? text) =>
        string.IsNullOrEmpty(text) ? "" : Blank.Replace(text.Replace("\uFFFC", " ").Replace("\u200B", ""), " ").Trim();
}
