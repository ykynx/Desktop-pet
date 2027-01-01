$ErrorActionPreference = 'Stop'

$source = @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class WinSitterHost
{
    private const uint WM_APP = 0x8000;
    private const uint WM_TIMER = 0x0113;
    private const uint EVENT_SYSTEM_MINIMIZESTART = 0x0016;
    private const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
    private const uint EVENT_OBJECT_DESTROY = 0x8001;
    private const uint EVENT_OBJECT_HIDE = 0x8003;
    private const uint EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
    private const uint WINEVENT_OUTOFCONTEXT = 0x0000;

    private const int GWL_STYLE = -16;
    private const int GWL_EXSTYLE = -20;
    private const int WS_CAPTION = 0x00C00000;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int GWLP_WNDPROC = -4;
    private const int DWMWA_CLOAKED = 14;
    private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int x;
        public int y;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    private delegate IntPtr WndProcDelegate(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate void WinEventDelegate(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsZoomed(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")]
    private static extern int DwmGetWindowAttributeRect(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

    [DllImport("user32.dll")]
    private static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc, WinEventDelegate lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);

    [DllImport("user32.dll")]
    private static extern bool UnhookWinEvent(IntPtr hWinEventHook);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateWindowEx(uint dwExStyle, string lpClassName, string lpWindowName, uint dwStyle, int x, int y, int nWidth, int nHeight, IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);

    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
    private static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

    [DllImport("user32.dll", EntryPoint = "CallWindowProcW")]
    private static extern IntPtr CallWindowProc(IntPtr lpPrevWndFunc, IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

    [DllImport("user32.dll")]
    private static extern bool TranslateMessage(ref MSG lpMsg);

    [DllImport("user32.dll")]
    private static extern IntPtr DispatchMessage(ref MSG lpMsg);

    [DllImport("user32.dll")]
    private static extern void PostQuitMessage(int nExitCode);

    [DllImport("user32.dll")]
    private static extern UIntPtr SetTimer(IntPtr hWnd, UIntPtr nIDEvent, uint uElapse, IntPtr lpTimerFunc);

    [DllImport("user32.dll")]
    private static extern bool KillTimer(IntPtr hWnd, UIntPtr uIDEvent);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    private static readonly object CmdLock = new object();
    private static readonly Queue<string> Commands = new Queue<string>();
    private static readonly HashSet<string> ExcludedClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow", "ApplicationManager_DesktopShellWindow",
        "Windows.Internal.Shell.TabProxyWindow", "MultitaskingViewFrame"
    };

    private static IntPtr _msgWnd = IntPtr.Zero;
    private static IntPtr _prevProc = IntPtr.Zero;
    private static WndProcDelegate _wndProc;
    private static WinEventDelegate _winEventProc;
    private static EnumWindowsProc _enumProc;

    private static IntPtr _target = IntPtr.Zero;
    private static IntPtr _hookLoc = IntPtr.Zero;
    private static IntPtr _hookObj = IntPtr.Zero;
    private static IntPtr _hookMin = IntPtr.Zero;
    private static int _lastL = int.MinValue;
    private static int _lastT = int.MinValue;
    private static int _lastR = int.MinValue;
    private static int _lastB = int.MinValue;
    private static bool _moveTimerActive = false;
    private static DateTime _lastMoveEmit = DateTime.MinValue;

    private static void WriteLine(string text)
    {
        try
        {
            Console.Out.WriteLine(text);
            Console.Out.Flush();
        }
        catch (Exception)
        {
        }
    }

    private static string[] SplitLine(string line)
    {
        return line.Trim().Split(new char[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
    }

    private static bool IsCloaked(IntPtr hwnd)
    {
        try
        {
            int cloaked = 0;
            int hr = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int));
            return hr == 0 && cloaked != 0;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static bool GetFrameRect(IntPtr hwnd, out RECT rect)
    {
        rect = new RECT();
        try
        {
            int hr = DwmGetWindowAttributeRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out rect, Marshal.SizeOf(typeof(RECT)));
            if (hr == 0 && rect.Right > rect.Left && rect.Bottom > rect.Top) return true;
        }
        catch (Exception)
        {
        }
        return GetWindowRect(hwnd, out rect);
    }

    private static IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (msg == WM_APP + 1)
        {
            DrainCommands();
            return IntPtr.Zero;
        }
        if (msg == WM_APP + 2)
        {
            uint eventType = (uint)wParam.ToInt64();
            if (eventType == EVENT_OBJECT_LOCATIONCHANGE)
            {
                ScheduleMove();
            }
            else
            {
                CheckTargetNow();
            }
            return IntPtr.Zero;
        }
        if (msg == WM_TIMER)
        {
            int id = wParam.ToInt32();
            if (id == 1)
            {
                if (_target != IntPtr.Zero) CheckTargetNow();
                return IntPtr.Zero;
            }
            if (id == 2)
            {
                KillTimer(_msgWnd, new UIntPtr(2));
                _moveTimerActive = false;
                _lastMoveEmit = DateTime.UtcNow;
                CheckTargetNow();
                return IntPtr.Zero;
            }
        }
        return CallWindowProc(_prevProc, hWnd, msg, wParam, lParam);
    }

    private static void DrainCommands()
    {
        while (true)
        {
            string line = null;
            lock (CmdLock)
            {
                if (Commands.Count > 0) line = Commands.Dequeue();
            }
            if (line == null) break;
            ProcessLine(line);
        }
    }

    private static void ProcessLine(string line)
    {
        if (string.IsNullOrEmpty(line)) return;
        string[] parts = SplitLine(line);
        if (parts.Length == 0) return;
        string command = parts[0];
        if (command == "PROBE")
        {
            if (parts.Length < 8)
            {
                WriteLine("PROBE 0 0 0 0 0 0 0");
                return;
            }
            string id = parts[1];
            int l = int.Parse(parts[2], CultureInfo.InvariantCulture);
            int t = int.Parse(parts[3], CultureInfo.InvariantCulture);
            int r = int.Parse(parts[4], CultureInfo.InvariantCulture);
            int b = int.Parse(parts[5], CultureInfo.InvariantCulture);
            int snap = int.Parse(parts[6], CultureInfo.InvariantCulture);
            int selfPid = int.Parse(parts[7], CultureInfo.InvariantCulture);
            Probe(id, l, t, r, b, snap, selfPid);
            return;
        }
        if (command == "ATTACH")
        {
            if (parts.Length < 2) return;
            long raw;
            if (!long.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out raw)) return;
            Attach(new IntPtr(raw));
            return;
        }
        if (command == "DETACH")
        {
            Detach();
            WriteLine("DETACH 1");
            return;
        }
        if (command == "PING")
        {
            WriteLine("PONG");
            return;
        }
        if (command == "QUIT")
        {
            PostQuitMessage(0);
            return;
        }
    }

    private static void Probe(string id, int l, int t, int r, int b, int snap, int selfPid)
    {
        int centerX = l + (r - l) / 2;
        int feet = b;
        IntPtr found = IntPtr.Zero;
        RECT foundRect = new RECT();
        _enumProc = delegate(IntPtr h, IntPtr lp)
        {
            if (!IsWindowVisible(h)) return true;
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid == 0 || (int)pid == selfPid) return true;
            int style = GetWindowLong(h, GWL_STYLE);
            if ((style & WS_CAPTION) != WS_CAPTION) return true;
            int exStyle = GetWindowLong(h, GWL_EXSTYLE);
            if ((exStyle & WS_EX_TOOLWINDOW) != 0) return true;
            if (IsIconic(h) || IsZoomed(h)) return true;
            if (IsCloaked(h)) return true;
            if (GetWindowTextLength(h) <= 0) return true;
            StringBuilder cls = new StringBuilder(128);
            GetClassName(h, cls, 128);
            if (ExcludedClasses.Contains(cls.ToString())) return true;
            RECT rect;
            if (!GetFrameRect(h, out rect)) return true;
            int width = rect.Right - rect.Left;
            int height = rect.Bottom - rect.Top;
            if (width < 80 || height < 60) return true;
            if (centerX < rect.Left + 8 || centerX > rect.Right - 8) return true;
            int diff = rect.Top - feet;
            if (diff < 0) diff = -diff;
            if (diff > snap) return true;
            found = h;
            foundRect = rect;
            return false;
        };
        EnumWindows(_enumProc, IntPtr.Zero);
        if (found == IntPtr.Zero)
        {
            WriteLine(string.Format(CultureInfo.InvariantCulture, "PROBE {0} 0 0 0 0 0 0", id));
            return;
        }
        WriteLine(string.Format(CultureInfo.InvariantCulture, "PROBE {0} 1 {1} {2} {3} {4} {5}", id, found.ToInt64(), foundRect.Left, foundRect.Top, foundRect.Right, foundRect.Bottom));
    }

    private static void OnWinEvent(IntPtr hHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime)
    {
        if (_target == IntPtr.Zero || hwnd != _target) return;
        if (_msgWnd != IntPtr.Zero)
        {
            PostMessage(_msgWnd, WM_APP + 2, new IntPtr((long)eventType), IntPtr.Zero);
        }
    }

    private static void Attach(IntPtr hwnd)
    {
        Detach();
        if (!IsWindow(hwnd))
        {
            WriteLine(string.Format(CultureInfo.InvariantCulture, "EVENT {0} gone", hwnd.ToInt64()));
            return;
        }
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        _target = hwnd;
        _lastL = int.MinValue;
        _lastT = int.MinValue;
        _lastR = int.MinValue;
        _lastB = int.MinValue;
        _hookLoc = SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, _winEventProc, pid, 0, WINEVENT_OUTOFCONTEXT);
        _hookObj = SetWinEventHook(EVENT_OBJECT_DESTROY, EVENT_OBJECT_HIDE, IntPtr.Zero, _winEventProc, pid, 0, WINEVENT_OUTOFCONTEXT);
        _hookMin = SetWinEventHook(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND, IntPtr.Zero, _winEventProc, pid, 0, WINEVENT_OUTOFCONTEXT);
        SetTimer(_msgWnd, new UIntPtr(1), 1000, IntPtr.Zero);
        WriteLine(string.Format(CultureInfo.InvariantCulture, "ATTACH {0} 1", hwnd.ToInt64()));
        CheckTargetNow();
    }

    private static void Detach()
    {
        if (_hookLoc != IntPtr.Zero)
        {
            UnhookWinEvent(_hookLoc);
            _hookLoc = IntPtr.Zero;
        }
        if (_hookObj != IntPtr.Zero)
        {
            UnhookWinEvent(_hookObj);
            _hookObj = IntPtr.Zero;
        }
        if (_hookMin != IntPtr.Zero)
        {
            UnhookWinEvent(_hookMin);
            _hookMin = IntPtr.Zero;
        }
        if (_msgWnd != IntPtr.Zero)
        {
            KillTimer(_msgWnd, new UIntPtr(1));
            KillTimer(_msgWnd, new UIntPtr(2));
        }
        _moveTimerActive = false;
        _target = IntPtr.Zero;
    }

    private static void ScheduleMove()
    {
        if (_target == IntPtr.Zero) return;
        DateTime now = DateTime.UtcNow;
        if ((now - _lastMoveEmit).TotalMilliseconds >= 33.0)
        {
            _lastMoveEmit = now;
            CheckTargetNow();
            return;
        }
        if (!_moveTimerActive)
        {
            _moveTimerActive = true;
            SetTimer(_msgWnd, new UIntPtr(2), 33, IntPtr.Zero);
        }
    }

    private static void EmitState(IntPtr hwnd, string state)
    {
        WriteLine(string.Format(CultureInfo.InvariantCulture, "EVENT {0} {1}", hwnd.ToInt64(), state));
    }

    private static void CheckTargetNow()
    {
        IntPtr h = _target;
        if (h == IntPtr.Zero) return;
        if (!IsWindow(h))
        {
            EmitState(h, "gone");
            Detach();
            return;
        }
        if (IsIconic(h))
        {
            EmitState(h, "minimized");
            Detach();
            return;
        }
        if (!IsWindowVisible(h) || IsCloaked(h))
        {
            EmitState(h, "hidden");
            Detach();
            return;
        }
        if (IsZoomed(h))
        {
            EmitState(h, "maximized");
            Detach();
            return;
        }
        RECT rect;
        if (!GetFrameRect(h, out rect))
        {
            EmitState(h, "gone");
            Detach();
            return;
        }
        if (rect.Left == _lastL && rect.Top == _lastT && rect.Right == _lastR && rect.Bottom == _lastB) return;
        _lastL = rect.Left;
        _lastT = rect.Top;
        _lastR = rect.Right;
        _lastB = rect.Bottom;
        WriteLine(string.Format(CultureInfo.InvariantCulture, "EVENT {0} move {1} {2} {3} {4}", h.ToInt64(), rect.Left, rect.Top, rect.Right, rect.Bottom));
    }

    private static void ReadLoop()
    {
        try
        {
            while (true)
            {
                string line = Console.In.ReadLine();
                if (line == null) break;
                lock (CmdLock)
                {
                    Commands.Enqueue(line);
                }
                if (_msgWnd != IntPtr.Zero) PostMessage(_msgWnd, WM_APP + 1, IntPtr.Zero, IntPtr.Zero);
            }
        }
        catch (Exception)
        {
        }
        lock (CmdLock)
        {
            Commands.Enqueue("QUIT");
        }
        if (_msgWnd != IntPtr.Zero) PostMessage(_msgWnd, WM_APP + 1, IntPtr.Zero, IntPtr.Zero);
    }

    public static void Run()
    {
        try
        {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
        }
        catch (EntryPointNotFoundException)
        {
            try
            {
                SetProcessDPIAware();
            }
            catch (Exception)
            {
            }
        }
        catch (Exception)
        {
        }

        _wndProc = new WndProcDelegate(WndProc);
        _winEventProc = new WinEventDelegate(OnWinEvent);
        _msgWnd = CreateWindowEx(0, "STATIC", "WinSitterHost", 0, 0, 0, 0, 0, new IntPtr(-3), IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (_msgWnd == IntPtr.Zero)
        {
            WriteLine("ERROR could not create helper window");
            return;
        }
        _prevProc = SetWindowLongPtr(_msgWnd, GWLP_WNDPROC, Marshal.GetFunctionPointerForDelegate(_wndProc));
        Thread reader = new Thread(new ThreadStart(ReadLoop));
        reader.IsBackground = true;
        reader.Start();
        WriteLine("READY");
        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
        {
            TranslateMessage(ref msg);
            DispatchMessage(ref msg);
        }
        Detach();
    }
}
'@

Add-Type -TypeDefinition $source -Language CSharp
[WinSitterHost]::Run()
