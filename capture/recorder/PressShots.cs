// The picture at the click that may end a step (contract C32): the filled-in
// form as it was when Save went down, with the place of the button on it. The
// capture app's own pictures come every few seconds and at a change of
// screen, so the form was often half empty, or already gone.
//
// The screen is copied at once and written to the folder on another thread;
// the capture app gets one line for each:
// {"v":1,"type":"screenshot","data":{"file","press","screen","window"?,"at"?}}
// with rectangles as [x, y, width, height] in the screen's physical pixels.

using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Threading.Tasks;

namespace Pdt.Recorder;

internal sealed class PressShots {
    // A picture is about a quarter of a megabyte: a key pad pressed fast gives one, not ten.
    internal const int MinGapMs = 400;

    private readonly string _folder;
    private readonly long _quality;
    private readonly Action<object> _emit;
    private readonly ConcurrentDictionary<Task, byte> _writing = new();
    private long _last = long.MinValue / 2;

    internal PressShots(string folder, long quality, Action<object> emit) {
        _folder = folder;
        _quality = quality is >= 1 and <= 100 ? quality : 60;
        _emit = emit;
    }

    internal void Take(long press, int x, int y, Box? window, Box? at) {
        if (press - _last < MinGapMs) return;
        _last = press;
        ScreenShooter.Picture picture;
        try { picture = ScreenShooter.Copy(x, y); }
        catch (Exception e) { Console.Error.WriteLine($"no picture of the click: {e.Message}"); return; }
        var file = FileName(press);
        var task = Task.Run(() => {
            using (picture) picture.Save(Path.Combine(_folder, file), _quality);
            _emit(new {
                v = 1, type = "screenshot",
                data = new { file, press, screen = picture.Screen.ToArray(), window = window?.ToArray(), at = at?.ToArray() },
            });
        });
        _writing[task] = 0;
        task.ContinueWith(t => {
            _writing.TryRemove(t, out _);
            if (t.Exception != null) Console.Error.WriteLine($"picture of the click not saved: {t.Exception.GetBaseException().Message}");
        });
    }

    /// <summary>Named as the capture app names its own (screenshots.js), by the moment of the click.</summary>
    internal static string FileName(long press) =>
        DateTimeOffset.FromUnixTimeMilliseconds(press).LocalDateTime.ToString("yyyyMMdd-HHmmss-fff") + "_click.jpg";

    internal void Wait(TimeSpan most) {
        try { Task.WaitAll(_writing.Keys.ToArray(), most); } catch { }
    }
}
