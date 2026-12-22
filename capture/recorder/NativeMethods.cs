// The few user32 calls the recorder makes outside UI Automation: the mouse
// pointer's position (the user's click on a control that takes no focus),
// the foreground window's title (a popup's events borrow it), and the
// per-monitor DPI awareness that keeps the pointer and UI Automation in the
// same (physical) pixels on a scaled display.

using System;
using System.Runtime.InteropServices;
using System.Text;

namespace Pdt.Recorder;

internal static class NativeMethods {
    [StructLayout(LayoutKind.Sequential)]
    internal struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")] internal static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hwnd, StringBuilder s, int max);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    private static readonly IntPtr PerMonitorAwareV2 = new(-4);

    /// <summary>
    /// Per-monitor DPI awareness, set once at start: GetCursorPos and UI
    /// Automation's coordinates are then both physical pixels, so the element
    /// under the pointer is found on a 125 or 150 percent display too. A
    /// failure (already set, an older Windows) leaves the default.
    /// </summary>
    internal static void UsePhysicalPixels() {
        try { SetProcessDpiAwarenessContext(PerMonitorAwareV2); } catch { }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] private static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] private static extern int GetWindowTextLength(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out RECT r, int size);
    private const uint GA_ROOT = 2;
    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;

    /// <summary>
    /// The visible frame of the window at a point, without its shadow; null
    /// when there is none. A menu or a drop-down list is a window without a
    /// title: the window in front of the same program is meant then.
    /// </summary>
    internal static Box? WindowBoxAt(int x, int y) {
        try {
            var h = GetAncestor(WindowFromPoint(new POINT { X = x, Y = y }), GA_ROOT);
            if (h == IntPtr.Zero) return null;
            if (GetWindowTextLength(h) == 0) {
                var front = GetForegroundWindow();
                GetWindowThreadProcessId(h, out var a);
                GetWindowThreadProcessId(front, out var b);
                if (a == b && front != IntPtr.Zero) h = front;
            }
            return WindowBox(h);
        } catch {
            return null;
        }
    }

    /// <summary>The visible frame of the window in front, or null.</summary>
    internal static Box? ForegroundWindowBox() {
        try {
            var h = GetForegroundWindow();
            return h == IntPtr.Zero ? null : WindowBox(h);
        } catch {
            return null;
        }
    }

    private static Box? WindowBox(IntPtr h) {
        if (DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, out var r, Marshal.SizeOf<RECT>()) != 0
            && !GetWindowRect(h, out r)) return null;
        return r.Right > r.Left && r.Bottom > r.Top ? new Box(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top) : null;
    }

    /// <summary>The process owning the foreground window, or null.</summary>
    internal static int? ForegroundProcessId() {
        try {
            var h = GetForegroundWindow();
            if (h == IntPtr.Zero) return null;
            GetWindowThreadProcessId(h, out var owner);
            return owner == 0 ? null : (int)owner;
        } catch {
            return null;
        }
    }

    /// <summary>Whether the foreground window belongs to <paramref name="pid"/>.</summary>
    internal static bool IsForegroundProcess(int pid) {
        try {
            var h = GetForegroundWindow();
            if (h == IntPtr.Zero) return false;
            GetWindowThreadProcessId(h, out var owner);
            return owner == (uint)pid;
        } catch {
            return false;
        }
    }

    /// <summary>The foreground window's title when that window belongs to <paramref name="pid"/>, else null.</summary>
    internal static string? ForegroundTitleOf(int pid) {
        try {
            var h = GetForegroundWindow();
            if (h == IntPtr.Zero) return null;
            GetWindowThreadProcessId(h, out var owner);
            if (owner != (uint)pid) return null;
            var sb = new StringBuilder(512);
            GetWindowText(h, sb, sb.Capacity);
            var t = sb.ToString();
            return string.IsNullOrEmpty(t) ? null : t;
        } catch {
            return null;
        }
    }
}
