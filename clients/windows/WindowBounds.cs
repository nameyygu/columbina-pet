using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

internal static class WindowBounds {
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    private delegate bool Visitor(IntPtr window, IntPtr arg);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor visit, IntPtr arg);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int count);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int count);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int key, out Rect rect, int size);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int key, out int value, int size);

    private static void Main() {
        var windows = new List<object>();
        EnumWindows(delegate(IntPtr window, IntPtr arg) {
            if (!IsWindowVisible(window) || IsIconic(window)) return true;
            int cloaked;
            if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
            Rect r;
            if (DwmGetWindowAttribute(window, 9, out r, 16) != 0 || r.Right <= r.Left || r.Bottom <= r.Top) return true;
            var title = new StringBuilder(512);
            var cls = new StringBuilder(256);
            GetClassName(window, cls, cls.Capacity);
            if (GetWindowText(window, title, title.Capacity) == 0 || cls.ToString() == "Progman" || cls.ToString() == "WorkerW") return true;
            windows.Add(new {handle = window.ToInt64().ToString(), name = title.ToString(),
                x = r.Left, y = r.Top, width = r.Right-r.Left, height = r.Bottom-r.Top});
            return true;
        }, IntPtr.Zero);
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.Write(new JavaScriptSerializer().Serialize(windows));
    }
}
