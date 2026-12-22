// One live element as ControlSight reads it. Each property is read once, when
// a rule asks for it, and an element that is gone by then reads as empty: a
// click may take its page away in a tenth of a second, so what is needed first
// (the control's type, name, place) is asked for in one call to its program.

using System;
using System.Collections.Generic;
using System.Windows.Automation;

namespace Pdt.Recorder;

internal sealed class UiaSeen : ISeen {
    private static readonly CacheRequest Together = MakeRequest();
    private readonly Lazy<string> _help, _labelledBy, _address;
    private readonly Lazy<bool> _canInvoke;
    private readonly Lazy<CellPlace?> _cell;
    private readonly Lazy<ISeen?> _parent, _previous;

    internal AutomationElement Element { get; }
    public string Type { get; }
    public string Name { get; }
    public Box? Rect { get; }

    private static CacheRequest MakeRequest() {
        var r = new CacheRequest();
        r.Add(AutomationElement.ControlTypeProperty);
        r.Add(AutomationElement.NameProperty);
        r.Add(AutomationElement.BoundingRectangleProperty);
        r.Add(AutomationElement.IsInvokePatternAvailableProperty);
        r.Add(AutomationElement.IsGridItemPatternAvailableProperty);
        r.Add(AutomationElement.HelpTextProperty);
        return r;
    }

    private UiaSeen(AutomationElement cached) {
        Element = cached;
        Type = Try(() => cached.Cached.ControlType?.ProgrammaticName.Replace("ControlType.", ""), "") ?? "";
        Name = Try(() => cached.Cached.Name, "") ?? "";
        Rect = Try(() => BoxOf(cached.Cached.BoundingRectangle), null);
        _help = new(() => Try(() => cached.Cached.HelpText, "") ?? "");
        _canInvoke = new(() => Try(() => cached.GetCachedPropertyValue(AutomationElement.IsInvokePatternAvailableProperty) is true, false));
        _labelledBy = new(() => Try(() => cached.Current.LabeledBy?.Current.Name, "") ?? "");
        _address = new(() => Try(() => cached.TryGetCurrentPattern(ValuePattern.Pattern, out var p)
            ? ((ValuePattern)p).Current.Value : "", "") ?? "");
        _cell = new(() => Try(ReadCell, null));
        _parent = new(() => Try(() => Of(TreeWalker.ControlViewWalker.GetParent(cached, Together)), null));
        _previous = new(() => Try(() => Of(TreeWalker.ControlViewWalker.GetPreviousSibling(cached, Together)), null));
    }

    public string Help => _help.Value;
    public string LabelledBy => _labelledBy.Value;
    public string PageAddress => _address.Value;
    public bool CanInvoke => _canInvoke.Value;
    public CellPlace? Cell => _cell.Value;
    public ISeen? Parent => _parent.Value;
    public ISeen? Previous => _previous.Value;

    /// <summary>The element at a point of the screen, or null.</summary>
    internal static UiaSeen? At(int x, int y) => Try(() => {
        using (Together.Activate()) return (UiaSeen?)Of(AutomationElement.FromPoint(new System.Windows.Point(x, y)));
    }, null);

    /// <summary>An element an event named, or null when it is gone.</summary>
    internal static UiaSeen? From(AutomationElement el) => Try(() => (UiaSeen?)Of(el.GetUpdatedCache(Together)), null);

    private static ISeen? Of(AutomationElement? el) => el == null ? null : new UiaSeen(el);

    public IEnumerable<string> TextInside {
        get {
            var found = Try(() => {
                using (Together.Activate()) {
                    return Element.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Text));
                }
            }, null);
            if (found == null) yield break;
            for (var i = 0; i < found.Count && i < 6; i++) yield return Try(() => found[i].Cached.Name, "") ?? "";
        }
    }

    private CellPlace? ReadCell() {
        if (Type != "DataItem" && Type != "Custom" && Type != "Edit" && Type != "Text") return null;
        var forms = ControlSight.FormsColumn(Name, Help);
        if (forms.Length > 0) return new CellPlace(forms, "");
        if (Element.GetCachedPropertyValue(AutomationElement.IsGridItemPatternAvailableProperty) is not true) return null;
        if (!Element.TryGetCurrentPattern(GridItemPattern.Pattern, out var gp)) return null;
        var at = ((GridItemPattern)gp).Current;
        var excel = Try(() => Element.Current.ClassName, "") == "XLSpreadsheetCell";
        var grid = Try(() => at.ContainingGrid.GetCurrentPattern(GridPattern.Pattern) as GridPattern, null);
        if (excel) {
            // The sheet's own rows and columns count from 1.
            if (at.Row <= 1) return new CellPlace("", "");
            return new CellPlace(ControlSight.HeadingOf(ValueAt(grid, 1, at.Column)), ValueAt(grid, at.Row, 1));
        }
        var column = "";
        var row = "";
        if (Element.TryGetCurrentPattern(TableItemPattern.Pattern, out var tp)) {
            var t = ((TableItemPattern)tp).Current;
            column = LastName(Try(() => t.GetColumnHeaderItems(), null));
            row = LastName(Try(() => t.GetRowHeaderItems(), null));
        }
        // A row is named by its first cell with words in it (the first ones may hold a tick box).
        for (var c = 0; row.Length == 0 && c < 3 && grid != null; c++) {
            var col = c;
            row = ControlSight.Clean(Try(() => grid.GetItem(at.Row, col)?.Current.Name, ""));
        }
        return new CellPlace(column, row);
    }

    private static string LastName(AutomationElement[]? heads) {
        if (heads == null) return "";
        for (var i = heads.Length - 1; i >= 0; i--) {
            var h = heads[i];
            var name = ControlSight.Clean(Try(() => h.Current.Name, ""));
            if (name.Length > 0) return name;
        }
        return "";
    }

    private static string ValueAt(GridPattern? grid, int row, int column) => Try(() => {
        var cell = grid?.GetItem(row, column);
        return cell != null && cell.TryGetCurrentPattern(ValuePattern.Pattern, out var p) ? ((ValuePattern)p).Current.Value : "";
    }, "") ?? "";

    internal static Box? BoxOf(System.Windows.Rect r) {
        if (r.IsEmpty || r.Width < 1 || r.Height < 1 || double.IsInfinity(r.X) || double.IsInfinity(r.Y)
            || double.IsInfinity(r.Width) || double.IsInfinity(r.Height)) return null;
        return new Box((int)r.X, (int)r.Y, (int)r.Width, (int)r.Height);
    }

    private static T Try<T>(Func<T> read, T otherwise) {
        try { return read(); } catch { return otherwise; }
    }
}
