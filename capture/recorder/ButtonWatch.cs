// The left mouse button, watched by asking Windows for its state a hundred
// times a second (GetAsyncKeyState, as WindowPicker does). Not a mouse hook:
// ADR-0001 rules hooks out, because security programs treat one as spying, and
// a slow hook delays every click on the computer. Asking changes nothing for
// the program that gets the click. Only this one button is asked for, never a
// key.

using System;
using System.Runtime.InteropServices;
using System.Threading;

namespace Pdt.Recorder;

/// <summary>The button's state over time, turned into presses and releases. Pure.</summary>
internal sealed class ButtonEdges {
    private bool _down;

    /// <summary>
    /// What happened since the last look: pressed, released, or both for a tap
    /// shorter than the time between two looks (<paramref name="tapped"/>:
    /// Windows says the button went down since it was last asked).
    /// </summary>
    internal (bool pressed, bool released) Next(bool down, bool tapped) {
        var was = _down;
        _down = down;
        if (down) return (!was, false);
        return was ? (false, true) : (tapped, tapped);
    }
}

internal sealed class ButtonWatch : IDisposable {
    private readonly Action<int, int, DateTime> _pressed;
    private readonly Action<int, int, DateTime> _released;
    private readonly ManualResetEventSlim _stop = new(false);
    private readonly Thread _thread;

    /// <summary>Both are called on the watching thread and must return at once.</summary>
    internal ButtonWatch(Action<int, int, DateTime> pressed, Action<int, int, DateTime> released) {
        _pressed = pressed;
        _released = released;
        _thread = new Thread(Loop) { IsBackground = true, Name = "pdt-button", Priority = ThreadPriority.AboveNormal };
    }

    internal void Start() => _thread.Start();

    public void Dispose() {
        _stop.Set();
        try { _thread.Join(200); } catch { }
    }

    private void Loop() {
        var edges = new ButtonEdges();
        var key = Button();
        GetAsyncKeyState(key);      // forget a press from before the recording
        while (!_stop.Wait(8)) {
            var state = GetAsyncKeyState(key);
            var (pressed, released) = edges.Next((state & 0x8000) != 0, (state & 1) != 0);
            if (!pressed && !released) continue;
            if (!NativeMethods.GetCursorPos(out var p)) continue;
            var at = DateTime.UtcNow;
            try {
                if (pressed) _pressed(p.X, p.Y, at);
                if (released) _released(p.X, p.Y, at);
            } catch { /* one click unread: the next one is read */ }
        }
    }

    // GetAsyncKeyState names the physical button: the right one is the main
    // one for a left-handed mouse.
    private static int Button() => GetSystemMetrics(SM_SWAPBUTTON) != 0 ? VK_RBUTTON : VK_LBUTTON;

    private const int VK_LBUTTON = 0x01, VK_RBUTTON = 0x02, SM_SWAPBUTTON = 23;
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int index);
}
