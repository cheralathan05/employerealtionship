param(
  [int]$Port = 43111,
  [string]$BackendHealthUrl = 'http://127.0.0.1:4000/api/health'
)

$ErrorActionPreference = 'Stop'

# Privacy-preserving native Win32 monitoring engine (C# compiled in-memory by Windows PowerShell):
# - System-wide Raw Input (RIDEV_INPUTSINK) counts ONLY key-down count, click count, scroll count, relative motion count.
#   NEVER reads virtual keys, scan codes, typed characters, passwords, or cursor coordinates.
# - Top-level hidden Win32 window (NOT HWND_MESSAGE) receives WM_POWERBROADCAST (Display sleep/wake, AC/Battery, Suspend/Resume),
#   WM_WTSSESSION_CHANGE (Lock/Unlock), WM_DISPLAYCHANGE (Monitor connect/disconnect/resolution), and WM_TIMECHANGE.
# - Physical NIC analyzer filters out virtual WSL/Hyper-V/VPN adapters and probes Internet vs Backend separately.

$win32NativeSource = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Tekzow.WinNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct LASTINPUTINFO {
    public uint cbSize;
    public uint dwTime;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct SYSTEM_POWER_STATUS {
    public byte ACLineStatus;
    public byte BatteryFlag;
    public byte BatteryLifePercent;
    public byte SystemStatusFlag;
    public int BatteryLifeTime;
    public int BatteryFullLifeTime;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MEMORYSTATUSEX {
    public uint dwLength;
    public uint dwMemoryLoad;
    public ulong ullTotalPhys;
    public ulong ullAvailPhys;
    public ulong ullTotalPageFile;
    public ulong ullAvailPageFile;
    public ulong ullTotalVirtual;
    public ulong ullAvailVirtual;
    public ulong ullAvailExtendedVirtual;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct FILETIME {
    public uint dwLowDateTime;
    public uint dwHighDateTime;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODEW {
    private const int CCHDEVICENAME = 32;
    private const int CCHFORMNAME = 32;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = CCHDEVICENAME)]
    public string dmDeviceName;
    public ushort dmSpecVersion;
    public ushort dmDriverVersion;
    public ushort dmSize;
    public ushort dmDriverExtra;
    public uint dmFields;
    public int dmPositionX;
    public int dmPositionY;
    public uint dmDisplayOrientation;
    public uint dmDisplayFixedOutput;
    public short dmColor;
    public short dmDuplex;
    public short dmYResolution;
    public short dmTTOption;
    public short dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = CCHFORMNAME)]
    public string dmFormName;
    public ushort dmLogPixels;
    public uint dmBitsPerPel;
    public uint dmPelsWidth;
    public uint dmPelsHeight;
    public uint dmDisplayFlags;
    public uint dmDisplayFrequency;
    public uint dmICMMethod;
    public uint dmICMIntent;
    public uint dmMediaType;
    public uint dmDitherType;
    public uint dmReserved1;
    public uint dmReserved2;
    public uint dmPanningWidth;
    public uint dmPanningHeight;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RAWINPUTDEVICE {
    public ushort usUsagePage;
    public ushort usUsage;
    public uint dwFlags;
    public IntPtr hwndTarget;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RAWINPUTHEADER {
    public uint dwType;
    public uint dwSize;
    public IntPtr hDevice;
    public IntPtr wParam;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct RAWMOUSE {
    [FieldOffset(0)] public ushort usFlags;
    [FieldOffset(4)] public uint ulButtons;
    [FieldOffset(4)] public ushort usButtonFlags;
    [FieldOffset(6)] public short usButtonData;
    [FieldOffset(8)] public uint ulRawButtons;
    [FieldOffset(12)] public int lLastX;
    [FieldOffset(16)] public int lLastY;
    [FieldOffset(20)] public uint ulExtraInformation;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RAWKEYBOARD {
    public ushort MakeCode;
    public ushort Flags;
    public ushort Reserved;
    public ushort VKey;
    public uint Message;
    public uint ExtraInformation;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {
    public int X;
    public int Y;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MSG {
    public IntPtr hwnd;
    public uint message;
    public IntPtr wParam;
    public IntPtr lParam;
    public uint time;
    public POINT pt;
  }

  public delegate IntPtr WndProcDelegate(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct WNDCLASSEXW {
    public uint cbSize;
    public uint style;
    public WndProcDelegate lpfnWndProc;
    public int cbClsExtra;
    public int cbWndExtra;
    public IntPtr hInstance;
    public IntPtr hIcon;
    public IntPtr hCursor;
    public IntPtr hbrBackground;
    public string lpszMenuName;
    public string lpszClassName;
    public IntPtr hIconSm;
  }

  public static class Api {
    [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
    [DllImport("kernel32.dll")] public static extern uint GetTickCount();
    [DllImport("kernel32.dll")] public static extern ulong GetTickCount64();
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetModuleHandleW(string lpModuleName);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool EnumDisplaySettingsW(string lpszDeviceName, int iModeNum, ref DEVMODEW lpDevMode);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder sb, int maxCount);
    [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", SetLastError = true)] public static extern bool CloseDesktop(IntPtr desk);
    [DllImport("kernel32.dll")] public static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS sps);
    [DllImport("kernel32.dll")] public static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX mem);
    [DllImport("kernel32.dll")] public static extern bool GetSystemTimes(out FILETIME idle, out FILETIME kernel, out FILETIME user);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool RegisterRawInputDevices([In] RAWINPUTDEVICE[] pRawInputDevices, uint uiNumDevices, uint cbSize);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint GetRawInputData(IntPtr hRawInput, uint uiCommand, IntPtr pData, ref uint pcbSize, uint cbSizeHeader);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern ushort RegisterClassExW([In] ref WNDCLASSEXW lpwcx);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateWindowExW(
      uint dwExStyle, string lpClassName, string lpWindowName, uint dwStyle,
      int x, int y, int nWidth, int nHeight,
      IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr DefWindowProcW(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern int GetMessageW(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

    [DllImport("user32.dll")] public static extern bool TranslateMessage([In] ref MSG lpMsg);
    [DllImport("user32.dll")] public static extern IntPtr DispatchMessageW([In] ref MSG lpMsg);

    [DllImport("wtsapi32.dll", SetLastError = true)]
    public static extern bool WTSRegisterSessionNotification(IntPtr hWnd, uint dwFlags);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr RegisterPowerSettingNotification(IntPtr hRecipient, [In] ref Guid PowerSettingGuid, uint Flags);
  }

  public sealed class SystemEventEntry {
    public string eventType;
    public string source;
    public long occurredAtMs;
  }

  public sealed class AppUsageItem {
    public string appName;
    public string windowTitle;
    public int seconds;
  }

  public sealed class NetworkSnapshot {
    public bool wifiConnected;
    public bool ethernetConnected;
    public bool networkConnected;
    public bool internetReachable;
    public bool backendReachable;
    public int? backendLatencyMs;
    public string activeInterface;
    public string connectionType;
    public List<Dictionary<string, string>> adapters = new List<Dictionary<string, string>>();
  }

  public sealed class DiagnosticsSnapshot {
    public string lifecycleState;
    public bool rawInputRegistered;
    public bool rawInputKeyboardActive;
    public bool rawInputMouseActive;
    public bool wtsRegistered;
    public bool powerSettingRegistered;
    public string initResult;
    public string lastError;
    public long lastKeyboardAtMs;
    public long lastMouseAtMs;
    public long lastSampleAtMs;
    public long lastSystemEventAtMs;
    public int recoveryCount;
    public string backendHealthUrl;
  }

  public static class MonitorEngine {
    private const uint WM_INPUT = 0x00FF;
    private const uint WM_DISPLAYCHANGE = 0x007E;
    private const uint WM_TIMECHANGE = 0x001E;
    private const uint WM_WTSSESSION_CHANGE = 0x02B1;
    private const uint WM_POWERBROADCAST = 0x0218;
    private const uint WM_QUERYENDSESSION = 0x0011;
    private const uint WM_ENDSESSION = 0x0016;

    private const uint WTS_CONSOLE_CONNECT = 0x1;
    private const uint WTS_CONSOLE_DISCONNECT = 0x2;
    private const uint WTS_SESSION_LOCK = 0x7;
    private const uint WTS_SESSION_UNLOCK = 0x8;

    private const uint PBT_APMPOWERSTATUSCHANGE = 0x000A;
    private const uint PBT_APMRESUMESUSPEND = 0x0007;
    private const uint PBT_APMSUSPEND = 0x0004;
    private const uint PBT_APMRESUMEAUTOMATIC = 0x0012;
    private const uint PBT_POWERSETTINGCHANGE = 0x8013;

    private const uint RIDEV_INPUTSINK = 0x00000100;
    private const uint RID_INPUT = 0x10000003;
    private const uint RIM_TYPEMOUSE = 0;
    private const uint RIM_TYPEKEYBOARD = 1;

    private static readonly Guid GUID_CONSOLE_DISPLAY_STATE = new Guid("6fe69556-704a-47a0-8f24-c28d936fda47");
    private static readonly Guid GUID_ACDC_POWER_SOURCE = new Guid("5d3e9a59-e9d5-4b00-a6bd-ff34ff516548");

    private static readonly object _sync = new object();
    private static readonly object _evLock = new object();
    private static readonly object _appLock = new object();
    private static readonly object _netLock = new object();

    private static WndProcDelegate _wndProcKeepAlive;
    private static IntPtr _hwnd = IntPtr.Zero;
    private static Thread _msgThread;
    private static Thread _samplerThread;
    private static Thread _netThread;

    public static string LifecycleState = "STOPPED";
    public static bool RawInputRegistered = false;
    public static bool WtsRegistered = false;
    public static bool PowerSettingRegistered = false;
    public static string InitResult = "NOT_INITIALIZED";
    public static string LastError = null;
    public static int RecoveryCount = 0;
    public static string BackendHealthUrl = "http://127.0.0.1:4000/api/health";

    private static volatile bool _collecting = false;
    private static volatile bool _onBreak = false;
    private static volatile bool _screenLocked = false;
    private static volatile bool _displaySleeping = false;
    private static volatile bool _systemSuspended = false;

    private static long _sessionStartMs = 0;
    private static int _kbCount = 0;
    private static int _mouseClickCount = 0;
    private static int _mouseScrollCount = 0;
    private static int _mouseMoveCount = 0;
    private static int _osFallbackActivityCount = 0;

    private static long _lastKbAtMs = 0;
    private static long _lastMouseAtMs = 0;
    private static long _lastSampleAtMs = 0;
    private static long _lastSystemEventAtMs = 0;
    private static uint _lastInputDwTime = 0;
    private static long _lastInputUtcMs = 0;
    private static long _lastWallMs = 0;
    private static ulong _lastUptimeMs = 0;
    private static long _lastClockDriftMs = 0;

    private static int _lastMonitorCount = 1;
    private static int? _lastAcLine = null;
    private static ulong _prevIdle = 0, _prevKern = 0, _prevUsr = 0;
    private static bool _hasPrevCpu = false;
    private static double _cachedCpuPct = 0.0;

    private static string _activeAppName = null;
    private static readonly Dictionary<string, AppUsageItem> _appUsages = new Dictionary<string, AppUsageItem>(StringComparer.OrdinalIgnoreCase);
    private static readonly List<SystemEventEntry> _events = new List<SystemEventEntry>();
    private static NetworkSnapshot _netState = new NetworkSnapshot();

    private static readonly int _hdrSize = Marshal.SizeOf(typeof(RAWINPUTHEADER));

    private static long NowUtcMs() {
      return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    }

    private static void PushEvent(string type, string source) {
      long ts = NowUtcMs();
      _lastSystemEventAtMs = ts;
      lock (_evLock) {
        if (_events.Count < 300) {
          _events.Add(new SystemEventEntry { eventType = type, source = source, occurredAtMs = ts });
        }
      }
    }

    public static void Initialize(string backendHealthUrl) {
      if (!string.IsNullOrEmpty(backendHealthUrl)) {
        BackendHealthUrl = backendHealthUrl;
      }
      lock (_sync) {
        if (_msgThread != null && _msgThread.IsAlive) return;
        LifecycleState = "INITIALIZING";
        _lastWallMs = NowUtcMs();
        _lastUptimeMs = Api.GetTickCount64();
        _lastMonitorCount = Math.Max(1, Api.GetSystemMetrics(80));
        var lii = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
        if (Api.GetLastInputInfo(ref lii)) {
          _lastInputDwTime = lii.dwTime;
          _lastInputUtcMs = _lastWallMs;
        }
        SYSTEM_POWER_STATUS sps;
        if (Api.GetSystemPowerStatus(out sps)) {
          _lastAcLine = (int)sps.ACLineStatus;
        }
        SampleCpuPctInternal();

        _msgThread = new Thread(WinMessageLoop) { IsBackground = true, Name = "TekzowWin32MsgLoop" };
        _msgThread.SetApartmentState(ApartmentState.STA);
        _msgThread.Start();

        _samplerThread = new Thread(BackgroundSamplerLoop) { IsBackground = true, Name = "TekzowSamplerLoop" };
        _samplerThread.Start();

        _netThread = new Thread(NetworkMonitorLoop) { IsBackground = true, Name = "TekzowNetMonitorLoop" };
        _netThread.Start();
      }
    }

    private static void WinMessageLoop() {
      try {
        IntPtr hMod = Api.GetModuleHandleW(null);
        string clsName = "TekzowNativeMonitorWnd_" + Process.GetCurrentProcess().Id;
        _wndProcKeepAlive = new WndProcDelegate(WndProc);

        var wc = new WNDCLASSEXW {
          cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEXW)),
          lpfnWndProc = _wndProcKeepAlive,
          hInstance = hMod,
          lpszClassName = clsName
        };
        Api.RegisterClassExW(ref wc);

        // Top-level hidden window (hWndParent = IntPtr.Zero, NOT HWND_MESSAGE)
        // Required on Windows so WM_POWERBROADCAST & WM_DISPLAYCHANGE are delivered!
        _hwnd = Api.CreateWindowExW(
          0, clsName, "Tekzow Native Monitor", 0,
          0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, hMod, IntPtr.Zero);

        if (_hwnd == IntPtr.Zero) {
          LifecycleState = "ERROR";
          LastError = "CreateWindowExW failed with Win32 error " + Marshal.GetLastWin32Error();
          InitResult = "WINDOW_CREATE_FAILED";
          return;
        }

        // Register privacy-preserving global Raw Input (RIDEV_INPUTSINK = works in all tabs/apps & minimized)
        var rids = new RAWINPUTDEVICE[2];
        rids[0] = new RAWINPUTDEVICE { usUsagePage = 0x01, usUsage = 0x06, dwFlags = RIDEV_INPUTSINK, hwndTarget = _hwnd };
        rids[1] = new RAWINPUTDEVICE { usUsagePage = 0x01, usUsage = 0x02, dwFlags = RIDEV_INPUTSINK, hwndTarget = _hwnd };
        RawInputRegistered = Api.RegisterRawInputDevices(rids, 2, (uint)Marshal.SizeOf(typeof(RAWINPUTDEVICE)));
        if (!RawInputRegistered) {
          LastError = "RegisterRawInputDevices failed: " + Marshal.GetLastWin32Error();
        }

        WtsRegistered = Api.WTSRegisterSessionNotification(_hwnd, 0 /* NOTIFY_FOR_THIS_SESSION */);
        Guid gDisp = GUID_CONSOLE_DISPLAY_STATE;
        Guid gPwr = GUID_ACDC_POWER_SOURCE;
        IntPtr hDisp = Api.RegisterPowerSettingNotification(_hwnd, ref gDisp, 0);
        IntPtr hPwr = Api.RegisterPowerSettingNotification(_hwnd, ref gPwr, 0);
        PowerSettingRegistered = (hDisp != IntPtr.Zero) && (hPwr != IntPtr.Zero);

        InitResult = RawInputRegistered ? "OK" : "PARTIAL_RAWINPUT_FAILED";
        LifecycleState = _collecting ? (_onBreak ? "PAUSED" : "RUNNING") : "STOPPED";

        MSG msg;
        while (Api.GetMessageW(out msg, IntPtr.Zero, 0, 0) > 0) {
          Api.TranslateMessage(ref msg);
          Api.DispatchMessageW(ref msg);
        }
      } catch (Exception ex) {
        LifecycleState = "ERROR";
        LastError = "WinMessageLoop crashed: " + ex.Message;
      }
    }

    private static IntPtr WndProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam) {
      if (msg == WM_INPUT) {
        if (_collecting && !_onBreak && !_screenLocked && !_displaySleeping) {
          HandleRawInput(lParam);
        }
      } else if (msg == WM_WTSSESSION_CHANGE) {
        uint code = (uint)wParam.ToInt64();
        if (code == WTS_SESSION_LOCK) {
          _screenLocked = true;
          PushEvent("SCREEN_LOCK", "windows_wts");
        } else if (code == WTS_SESSION_UNLOCK) {
          _screenLocked = false;
          PushEvent("SCREEN_UNLOCK", "windows_wts");
        } else if (code == WTS_CONSOLE_DISCONNECT) {
          PushEvent("SESSION_DISCONNECT", "windows_wts");
        } else if (code == WTS_CONSOLE_CONNECT) {
          PushEvent("SESSION_RECONNECT", "windows_wts");
        }
      } else if (msg == WM_POWERBROADCAST) {
        uint evt = (uint)wParam.ToInt64();
        if (evt == PBT_APMSUSPEND) {
          _systemSuspended = true;
          _displaySleeping = true;
          PushEvent("SYSTEM_SUSPEND", "windows_power");
        } else if (evt == PBT_APMRESUMEAUTOMATIC || evt == PBT_APMRESUMESUSPEND) {
          _displaySleeping = false;
          PushEvent("SYSTEM_RESUME", "windows_power");
        } else if (evt == PBT_APMPOWERSTATUSCHANGE) {
          CheckPowerTransition();
        } else if (evt == PBT_POWERSETTINGCHANGE && lParam != IntPtr.Zero) {
          var settingGuid = (Guid)Marshal.PtrToStructure(lParam, typeof(Guid));
          int val = Marshal.ReadInt32(lParam, 20);
          if (settingGuid == GUID_CONSOLE_DISPLAY_STATE) {
            if (val == 0) {
              _displaySleeping = true;
              PushEvent("DISPLAY_SLEEP", "windows_power_setting");
            } else if (val == 1) {
              _displaySleeping = false;
              PushEvent("DISPLAY_WAKE", "windows_power_setting");
            } else if (val == 2) {
              PushEvent("DISPLAY_DIMMED", "windows_power_setting");
            }
          } else if (settingGuid == GUID_ACDC_POWER_SOURCE) {
            PushEvent(val == 0 ? "POWER_AC_CONNECTED" : "POWER_BATTERY_DISCHARGING", "windows_power_setting");
          }
        }
      } else if (msg == WM_DISPLAYCHANGE) {
        int nowMonitors = Math.Max(1, Api.GetSystemMetrics(80));
        if (nowMonitors > _lastMonitorCount) {
          PushEvent("DISPLAY_CONNECTED", "windows_display");
        } else if (nowMonitors < _lastMonitorCount) {
          PushEvent("DISPLAY_DISCONNECTED", "windows_display");
        } else {
          PushEvent("DISPLAY_CONFIG_CHANGED", "windows_display");
        }
        _lastMonitorCount = nowMonitors;
      } else if (msg == WM_TIMECHANGE) {
        PushEvent("CLOCK_ANOMALY", "windows_timechange");
      } else if (msg == WM_QUERYENDSESSION || msg == WM_ENDSESSION) {
        _systemSuspended = true;
        PushEvent("SYSTEM_SHUTDOWN_PENDING", "windows_power");
      }
      return Api.DefWindowProcW(hwnd, msg, wParam, lParam);
    }

    private static void HandleRawInput(IntPtr hRawInput) {
      uint size = 0;
      Api.GetRawInputData(hRawInput, RID_INPUT, IntPtr.Zero, ref size, (uint)_hdrSize);
      if (size == 0 || size > 4096) return;

      IntPtr buffer = Marshal.AllocHGlobal((int)size);
      try {
        uint copied = Api.GetRawInputData(hRawInput, RID_INPUT, buffer, ref size, (uint)_hdrSize);
        if (copied == unchecked((uint)-1)) return;

        var hdr = (RAWINPUTHEADER)Marshal.PtrToStructure(buffer, typeof(RAWINPUTHEADER));
        IntPtr bodyPtr = IntPtr.Add(buffer, _hdrSize);
        long now = NowUtcMs();

        if (hdr.dwType == RIM_TYPEKEYBOARD) {
          var kb = (RAWKEYBOARD)Marshal.PtrToStructure(bodyPtr, typeof(RAWKEYBOARD));
          // Privacy invariant: ONLY test Break bit (Flags & 1 == 0 means key down). NEVER read VKey or MakeCode!
          if ((kb.Flags & 0x01) == 0) {
            Interlocked.Increment(ref _kbCount);
            Interlocked.Exchange(ref _lastKbAtMs, now);
            Interlocked.Exchange(ref _lastInputUtcMs, now);
          }
        } else if (hdr.dwType == RIM_TYPEMOUSE) {
          var ms = (RAWMOUSE)Marshal.PtrToStructure(bodyPtr, typeof(RAWMOUSE));
          ushort bf = ms.usButtonFlags;
          // Left/Right/Middle/X1/X2 button down flags (bits 0, 2, 4, 6, 8)
          if ((bf & 0x0155) != 0) {
            Interlocked.Increment(ref _mouseClickCount);
            Interlocked.Exchange(ref _lastMouseAtMs, now);
            Interlocked.Exchange(ref _lastInputUtcMs, now);
          }
          // Vertical or horizontal wheel scroll
          if ((bf & 0x0C00) != 0) {
            Interlocked.Increment(ref _mouseScrollCount);
            Interlocked.Exchange(ref _lastMouseAtMs, now);
            Interlocked.Exchange(ref _lastInputUtcMs, now);
          }
          // Relative movement only (never cursor coordinates)
          if (ms.lLastX != 0 || ms.lLastY != 0) {
            Interlocked.Increment(ref _mouseMoveCount);
            Interlocked.Exchange(ref _lastInputUtcMs, now);
          }
        }
      } finally {
        Marshal.FreeHGlobal(buffer);
      }
    }

    private static void CheckPowerTransition() {
      SYSTEM_POWER_STATUS sps;
      if (!Api.GetSystemPowerStatus(out sps)) return;
      int curAc = (int)sps.ACLineStatus;
      if (_lastAcLine.HasValue && _lastAcLine.Value != curAc) {
        if (curAc == 1) PushEvent("POWER_AC_CONNECTED", "windows_power");
        else if (curAc == 0) PushEvent("POWER_BATTERY_DISCHARGING", "windows_power");
      }
      _lastAcLine = curAc;
    }

    private static void BackgroundSamplerLoop() {
      bool prevLocked = TestScreenLockedRaw();
      while (true) {
        try {
          Thread.Sleep(1000);
          long nowWall = NowUtcMs();
          ulong nowUp = Api.GetTickCount64();
          long wallDelta = nowWall - _lastWallMs;
          long upDelta = (long)(nowUp - _lastUptimeMs);
          long drift = wallDelta - upDelta;
          _lastWallMs = nowWall;
          _lastUptimeMs = nowUp;

          if (Math.Abs(drift) > 5000) {
            _lastClockDriftMs = drift;
            if (Math.Abs(drift) > 15000) {
              PushEvent("CLOCK_ANOMALY", "windows_clock");
            }
          }

          bool locked = TestScreenLockedRaw();
          if (locked != prevLocked) {
            prevLocked = locked;
            _screenLocked = locked;
            PushEvent(locked ? "SCREEN_LOCK" : "SCREEN_UNLOCK", "windows_desktop");
          }

          CheckPowerTransition();
          SampleCpuPctInternal();

          if (_collecting && !_onBreak) {
            if (!RawInputRegistered || locked || _displaySleeping) {
              Interlocked.Increment(ref _bucketUnclassifiedSec);
            } else {
              // Secondary UIPI check via GetLastInputInfo (catches elevated windows where RawInput isn't delivered)
              var lii = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
              if (Api.GetLastInputInfo(ref lii) && lii.dwTime != _lastInputDwTime) {
                _lastInputDwTime = lii.dwTime;
                Interlocked.Exchange(ref _lastInputUtcMs, nowWall);
                Interlocked.Increment(ref _osFallbackActivityCount);
              }
              if (GetOsIdleSeconds() >= _idleThresholdSeconds) {
                Interlocked.Increment(ref _bucketIdleSec);
              } else {
                Interlocked.Increment(ref _bucketActiveSec);
              }
            }
          }

          if (_collecting && !_onBreak && !locked && !_displaySleeping) {

            // Sample foreground process & window title cleanly (1Hz)
            IntPtr fg = Api.GetForegroundWindow();
            if (fg != IntPtr.Zero) {
              uint pid = 0;
              Api.GetWindowThreadProcessId(fg, out pid);
              if (pid > 0) {
                try {
                  using (var p = Process.GetProcessById((int)pid)) {
                    string app = p.ProcessName + ".exe";
                    var sb = new StringBuilder(160);
                    int len = Api.GetWindowTextW(fg, sb, sb.Capacity);
                    string title = len > 0 ? sb.ToString(0, Math.Min(len, 120)) : null;
                    _activeAppName = app;
                    lock (_appLock) {
                      AppUsageItem item;
                      if (!_appUsages.TryGetValue(app, out item)) {
                        item = new AppUsageItem { appName = app, windowTitle = title, seconds = 0 };
                        _appUsages[app] = item;
                      }
                      if (!string.IsNullOrEmpty(title)) item.windowTitle = title;
                      item.seconds += 1;
                    }
                  }
                } catch {}
              }
            }
          }
          _lastSampleAtMs = nowWall;
        } catch (Exception ex) {
          LastError = "Sampler loop error: " + ex.Message;
        }
      }
    }

    private static bool IsPhysicalAdapter(NetworkInterface nic) {
      if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
          nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel) return false;
      string desc = (nic.Description ?? "") + " " + (nic.Name ?? "");
      string d = desc.ToLowerInvariant();
      if (d.Contains("hyper-v") || d.Contains("vethernet") || d.Contains("wsl") ||
          d.Contains("virtual") || d.Contains("tap-windows") || d.Contains("vpn") ||
          d.Contains("vmware") || d.Contains("virtualbox") || d.Contains("bluetooth")) {
        return false;
      }
      return nic.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ||
             nic.NetworkInterfaceType == NetworkInterfaceType.Ethernet ||
             nic.NetworkInterfaceType == NetworkInterfaceType.GigabitEthernet;
    }

    private static bool ProbeTcpEndpoint(string host, int port, int timeoutMs) {
      try {
        using (var client = new TcpClient()) {
          var ar = client.BeginConnect(host, port, null, null);
          if (!ar.AsyncWaitHandle.WaitOne(timeoutMs, false)) return false;
          client.EndConnect(ar);
          return true;
        }
      } catch {
        return false;
      }
    }

    private static void NetworkMonitorLoop() {
      bool? prevNet = null;
      bool? prevInternet = null;
      bool? prevBackend = null;
      int loopTick = 0;

      while (true) {
        try {
          var next = new NetworkSnapshot();
          foreach (var nic in NetworkInterface.GetAllNetworkInterfaces()) {
            if (!IsPhysicalAdapter(nic)) continue;
            bool isUp = nic.OperationalStatus == OperationalStatus.Up;
            bool hasGateway = false;
            try {
              var ip = nic.GetIPProperties();
              hasGateway = ip != null && ip.GatewayAddresses != null && ip.GatewayAddresses.Count > 0;
            } catch {}

            next.adapters.Add(new Dictionary<string, string> {
              { "name", nic.Name },
              { "type", nic.Description },
              { "status", nic.OperationalStatus.ToString() }
            });

            if (isUp && hasGateway) {
              if (nic.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) {
                next.wifiConnected = true;
                if (next.activeInterface == null) {
                  next.activeInterface = nic.Name;
                  next.connectionType = "wifi";
                }
              } else {
                next.ethernetConnected = true;
                if (next.activeInterface == null) {
                  next.activeInterface = nic.Name;
                  next.connectionType = "ethernet";
                }
              }
            }
          }

          next.networkConnected = next.wifiConnected || next.ethernetConnected;
          if (!next.networkConnected) {
            next.connectionType = "none";
          }

          // Separate check: Internet reachable? (only meaningful if a physical adapter has a gateway)
          next.internetReachable = next.networkConnected &&
            (ProbeTcpEndpoint("1.1.1.1", 53, 850) || ProbeTcpEndpoint("8.8.8.8", 53, 850));

          // Separate check: Backend API reachable & RTT? (check every 15s or on connectivity change)
          if (loopTick % 5 == 0 || !prevBackend.HasValue || (prevNet.HasValue && prevNet.Value != next.networkConnected)) {
            try {
              var sw = Stopwatch.StartNew();
              var req = (HttpWebRequest)WebRequest.Create(BackendHealthUrl);
              req.Timeout = 1000;
              req.ReadWriteTimeout = 1000;
              req.Method = "GET";
              using (var resp = (HttpWebResponse)req.GetResponse()) {
                sw.Stop();
                next.backendReachable = ((int)resp.StatusCode >= 200 && (int)resp.StatusCode < 500);
                next.backendLatencyMs = (int)sw.ElapsedMilliseconds;
              }
            } catch (WebException wex) {
              var errResp = wex.Response as HttpWebResponse;
              if (errResp != null) {
                next.backendReachable = ((int)errResp.StatusCode >= 200 && (int)errResp.StatusCode < 500);
                next.backendLatencyMs = 5;
                errResp.Close();
              } else {
                next.backendReachable = false;
                next.backendLatencyMs = null;
              }
            } catch {
              next.backendReachable = false;
              next.backendLatencyMs = null;
            }
          } else {
            next.backendReachable = prevBackend.Value;
            lock (_netLock) {
              next.backendLatencyMs = _netState.backendLatencyMs;
            }
          }
          loopTick++;

          if (prevNet.HasValue && prevNet.Value != next.networkConnected) {
            PushEvent(next.networkConnected ? "NETWORK_CONNECTED" : "NETWORK_DISCONNECTED", "windows_network");
          }
          if (prevInternet.HasValue && prevInternet.Value != next.internetReachable) {
            PushEvent(next.internetReachable ? "INTERNET_RESTORED" : "INTERNET_LOST", "windows_network");
          }
          if (prevBackend.HasValue && prevBackend.Value != next.backendReachable) {
            PushEvent(next.backendReachable ? "BACKEND_RESTORED" : "BACKEND_UNREACHABLE", "tekzow_sync");
          }
          prevNet = next.networkConnected;
          prevInternet = next.internetReachable;
          prevBackend = next.backendReachable;

          lock (_netLock) {
            _netState = next;
          }
        } catch (Exception ex) {
          LastError = "Network monitor error: " + ex.Message;
        }
        Thread.Sleep(3000);
      }
    }

    private static void SampleCpuPctInternal() {
      FILETIME fIdle, fKern, fUsr;
      if (!Api.GetSystemTimes(out fIdle, out fKern, out fUsr)) return;
      ulong i = ((ulong)fIdle.dwHighDateTime << 32) | fIdle.dwLowDateTime;
      ulong k = ((ulong)fKern.dwHighDateTime << 32) | fKern.dwLowDateTime;
      ulong u = ((ulong)fUsr.dwHighDateTime << 32) | fUsr.dwLowDateTime;
      if (!_hasPrevCpu) {
        _prevIdle = i; _prevKern = k; _prevUsr = u;
        _hasPrevCpu = true;
        _cachedCpuPct = 0.0;
        return;
      }
      ulong di = i - _prevIdle;
      ulong dk = k - _prevKern;
      ulong du = u - _prevUsr;
      _prevIdle = i; _prevKern = k; _prevUsr = u;
      ulong total = dk + du;
      if (total == 0) { _cachedCpuPct = 0.0; return; }
      double busy = Math.Max(0.0, (double)(total - di));
      _cachedCpuPct = Math.Round((busy / total) * 100.0, 1);
    }

    public static bool TestScreenLockedRaw() {
      if (_screenLocked) return true;
      try {
        IntPtr desk = Api.OpenInputDesktop(0, false, 1);
        if (desk == IntPtr.Zero) return true;
        Api.CloseDesktop(desk);
        return false;
      } catch {
        return false;
      }
    }

    private static string _activeSessionId = null;
    private static int _idleThresholdSeconds = 300;
    private static int _bucketActiveSec = 0;
    private static int _bucketIdleSec = 0;
    private static int _bucketUnclassifiedSec = 0;

    public static void SetIdleThreshold(int seconds) {
      if (seconds >= 1 && seconds <= 86400) {
        _idleThresholdSeconds = seconds;
      }
    }

    public static void StartCollection(string sessionId = null) {
      long now = NowUtcMs();
      // Idempotent guard: never wipe in-flight bucket counters on navigation/remount for the same session!
      if (_collecting && (string.IsNullOrEmpty(sessionId) || sessionId == _activeSessionId)) {
        LifecycleState = RawInputRegistered ? (_onBreak ? "PAUSED" : "RUNNING") : "ERROR";
        return;
      }
      _activeSessionId = sessionId;
      Interlocked.Exchange(ref _kbCount, 0);
      Interlocked.Exchange(ref _mouseClickCount, 0);
      Interlocked.Exchange(ref _mouseScrollCount, 0);
      Interlocked.Exchange(ref _mouseMoveCount, 0);
      Interlocked.Exchange(ref _osFallbackActivityCount, 0);
      Interlocked.Exchange(ref _bucketActiveSec, 0);
      Interlocked.Exchange(ref _bucketIdleSec, 0);
      Interlocked.Exchange(ref _bucketUnclassifiedSec, 0);
      _lastClockDriftMs = 0;
      _systemSuspended = false;
      _sessionStartMs = now;
      Interlocked.Exchange(ref _lastInputUtcMs, now);
      lock (_appLock) { _appUsages.Clear(); }
      _onBreak = false;
      _collecting = true;
      LifecycleState = RawInputRegistered ? "RUNNING" : "ERROR";
      PushEvent("MONITORING_STARTED", "tekzow_agent");
    }

    public static void StopCollection() {
      _collecting = false;
      _onBreak = false;
      _activeSessionId = null;
      Interlocked.Exchange(ref _kbCount, 0);
      Interlocked.Exchange(ref _mouseClickCount, 0);
      Interlocked.Exchange(ref _mouseScrollCount, 0);
      Interlocked.Exchange(ref _mouseMoveCount, 0);
      Interlocked.Exchange(ref _osFallbackActivityCount, 0);
      Interlocked.Exchange(ref _bucketActiveSec, 0);
      Interlocked.Exchange(ref _bucketIdleSec, 0);
      Interlocked.Exchange(ref _bucketUnclassifiedSec, 0);
      lock (_appLock) { _appUsages.Clear(); }
      LifecycleState = "STOPPED";
      PushEvent("MONITORING_STOPPED", "tekzow_agent");
    }

    public static void SetBackendHealthUrl(string url) {
      if (!string.IsNullOrEmpty(url)) BackendHealthUrl = url;
    }

    public static void SetBreak(bool onBreak) {
      _onBreak = onBreak;
      if (_collecting) {
        LifecycleState = onBreak ? "PAUSED" : (RawInputRegistered ? "RUNNING" : "ERROR");
      }
    }

    public static long GetOsIdleSeconds() {
      long now = NowUtcMs();
      long lastIn = Interlocked.Read(ref _lastInputUtcMs);
      long rawIdleSec = lastIn > 0 && now >= lastIn ? (now - lastIn) / 1000 : 0;
      var lii = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
      long osIdleSec = rawIdleSec;
      if (Api.GetLastInputInfo(ref lii)) {
        uint nowTick = Api.GetTickCount();
        uint diff = nowTick >= lii.dwTime ? (nowTick - lii.dwTime) : 0;
        osIdleSec = Math.Min(rawIdleSec, (long)(diff / 1000));
      }
      return osIdleSec;
    }

    public static Dictionary<string, object> PeekLiveCounters() {
      return new Dictionary<string, object> {
        { "keyboardCount", Thread.VolatileRead(ref _kbCount) },
        { "mouseClickCount", Thread.VolatileRead(ref _mouseClickCount) },
        { "mouseScrollCount", Thread.VolatileRead(ref _mouseScrollCount) },
        { "mouseMovementCount", Thread.VolatileRead(ref _mouseMoveCount) },
        { "lastKeyboardAtMs", Interlocked.Read(ref _lastKbAtMs) },
        { "lastMouseAtMs", Interlocked.Read(ref _lastMouseAtMs) },
        { "secondsSinceLastInput", GetOsIdleSeconds() },
        { "activeSeconds", Thread.VolatileRead(ref _bucketActiveSec) },
        { "idleSeconds", Thread.VolatileRead(ref _bucketIdleSec) },
        { "unclassifiedSeconds", Thread.VolatileRead(ref _bucketUnclassifiedSec) },
        { "isCollecting", _collecting },
        { "isOnBreak", _onBreak },
        { "isScreenLocked", TestScreenLockedRaw() },
        { "isDisplaySleeping", _displaySleeping }
      };
    }

    public static Dictionary<string, object> TakeSampleAndReset() {
      int kb = Interlocked.Exchange(ref _kbCount, 0);
      int clicks = Interlocked.Exchange(ref _mouseClickCount, 0);
      int scrolls = Interlocked.Exchange(ref _mouseScrollCount, 0);
      int moves = Interlocked.Exchange(ref _mouseMoveCount, 0);
      int osFallback = Interlocked.Exchange(ref _osFallbackActivityCount, 0);
      long drift = Interlocked.Exchange(ref _lastClockDriftMs, 0);
      bool suspended = _systemSuspended;
      _systemSuspended = false;

      var apps = new List<Dictionary<string, object>>();
      lock (_appLock) {
        foreach (var kv in _appUsages) {
          if (kv.Value.seconds > 0) {
            apps.Add(new Dictionary<string, object> {
              { "appName", kv.Value.appName },
              { "windowTitle", kv.Value.windowTitle },
              { "seconds", kv.Value.seconds }
            });
          }
        }
        _appUsages.Clear();
      }

      long now = NowUtcMs();
      long lastIn = Interlocked.Read(ref _lastInputUtcMs);
      long rawIdleSec = lastIn > 0 && now >= lastIn ? (now - lastIn) / 1000 : 0;
      var lii = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO)) };
      long osIdleSec = rawIdleSec;
      if (Api.GetLastInputInfo(ref lii)) {
        uint nowTick = Api.GetTickCount();
        uint diff = nowTick >= lii.dwTime ? (nowTick - lii.dwTime) : 0;
        osIdleSec = Math.Min(rawIdleSec, (long)(diff / 1000));
      }

      int actSec = Interlocked.Exchange(ref _bucketActiveSec, 0);
      int idlSec = Interlocked.Exchange(ref _bucketIdleSec, 0);
      int uncSec = Interlocked.Exchange(ref _bucketUnclassifiedSec, 0);

      return new Dictionary<string, object> {
        { "rawInputActive", RawInputRegistered },
        { "keyboardCount", kb },
        { "mouseClickCount", clicks },
        { "mouseScrollCount", scrolls },
        { "mouseMovementCount", moves },
        { "osInputEvents", osFallback + kb + clicks + scrolls },
        { "activeSeconds", actSec },
        { "idleSeconds", idlSec },
        { "unclassifiedSeconds", uncSec },
        { "lastKeyboardAtMs", Interlocked.Read(ref _lastKbAtMs) },
        { "lastMouseAtMs", Interlocked.Read(ref _lastMouseAtMs) },
        { "secondsSinceLastInput", osIdleSec },
        { "monotonicElapsedMs", _collecting ? Math.Max(0L, now - _sessionStartMs) : 0L },
        { "isCollecting", _collecting },
        { "isOnBreak", _onBreak },
        { "permissionLost", !RawInputRegistered },
        { "isDeviceLocked", TestScreenLockedRaw() },
        { "isDisplaySleeping", _displaySleeping },
        { "isSystemSuspended", suspended || Math.Abs(drift) > 30000 },
        { "clockDriftMs", drift },
        { "appUsages", apps }
      };
    }

    public static NetworkSnapshot GetNetwork() {
      lock (_netLock) {
        return _netState;
      }
    }

    public static double GetCpuPct() {
      return _cachedCpuPct;
    }

    public static string GetActiveAppName() {
      return _activeAppName;
    }

    public static List<SystemEventEntry> DrainEvents() {
      lock (_evLock) {
        var copy = new List<SystemEventEntry>(_events);
        _events.Clear();
        return copy;
      }
    }

    public static DiagnosticsSnapshot GetDiagnostics() {
      return new DiagnosticsSnapshot {
        lifecycleState = LifecycleState,
        rawInputRegistered = RawInputRegistered,
        rawInputKeyboardActive = RawInputRegistered && _collecting,
        rawInputMouseActive = RawInputRegistered && _collecting,
        wtsRegistered = WtsRegistered,
        powerSettingRegistered = PowerSettingRegistered,
        initResult = InitResult,
        lastError = LastError,
        lastKeyboardAtMs = Interlocked.Read(ref _lastKbAtMs),
        lastMouseAtMs = Interlocked.Read(ref _lastMouseAtMs),
        lastSampleAtMs = _lastSampleAtMs,
        lastSystemEventAtMs = _lastSystemEventAtMs,
        recoveryCount = RecoveryCount,
        backendHealthUrl = BackendHealthUrl
      };
    }
  }
}
'@

Add-Type -TypeDefinition $win32NativeSource -ReferencedAssemblies @('System.dll', 'System.Core.dll') | Out-Null

# Cache static hardware inventory once at startup (never blocks HTTP requests)
$cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.CurrentHorizontalResolution -gt 0 } | Select-Object -First 1
$regVer = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'

[Tekzow.WinNative.MonitorEngine]::Initialize($BackendHealthUrl)
Start-Sleep -Milliseconds 300

$allowedOrigins = @(
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3100',
  'http://127.0.0.1:3100',
  'http://localhost:1420',
  'http://127.0.0.1:1420',
  'http://localhost:1421',
  'http://127.0.0.1:1421'
)

function Get-InventorySnapshot {
  $mem = New-Object Tekzow.WinNative.MEMORYSTATUSEX
  $mem.dwLength = [uint32][System.Runtime.InteropServices.Marshal]::SizeOf($mem)
  [void][Tekzow.WinNative.Api]::GlobalMemoryStatusEx([ref]$mem)
  $totalMb = [int]($mem.ullTotalPhys / 1MB)

  $monCount = [Math]::Max(1, [Tekzow.WinNative.Api]::GetSystemMetrics(80))
  $dm = New-Object Tekzow.WinNative.DEVMODEW
  $dm.dmSize = [uint16][System.Runtime.InteropServices.Marshal]::SizeOf($dm)
  $res = if ($gpu.CurrentHorizontalResolution) { "$($gpu.CurrentHorizontalResolution)x$($gpu.CurrentVerticalResolution)" } else { $null }
  $hz = if ($gpu.CurrentRefreshRate -gt 1) { [int]$gpu.CurrentRefreshRate } else { $null }
  if ([Tekzow.WinNative.Api]::EnumDisplaySettingsW($null, -1, [ref]$dm)) {
    if ($dm.dmPelsWidth -gt 0) { $res = "$($dm.dmPelsWidth)x$($dm.dmPelsHeight)" }
    if ($dm.dmDisplayFrequency -gt 1) { $hz = [int]$dm.dmDisplayFrequency }
  }

  $sps = New-Object Tekzow.WinNative.SYSTEM_POWER_STATUS
  $batPresent = $null
  if ([Tekzow.WinNative.Api]::GetSystemPowerStatus([ref]$sps)) {
    $batPresent = (($sps.BatteryFlag -band 128) -eq 0)
  }

  $net = [Tekzow.WinNative.MonitorEngine]::GetNetwork()
  $uptimeSec = [long]([Tekzow.WinNative.Api]::GetTickCount64() / 1000)
  $bootAt = [DateTime]::UtcNow.AddSeconds(-$uptimeSec).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')

  return @{
    hostname = $env:COMPUTERNAME
    manufacturer = if ($cs.Manufacturer) { $cs.Manufacturer.Trim() } else { $null }
    model = if ($cs.Model) { $cs.Model.Trim() } else { $null }
    windowsEdition = if ($os.Caption) { $os.Caption.Trim() } else { $regVer.ProductName }
    windowsVersion = $regVer.DisplayVersion
    windowsBuild = $regVer.CurrentBuildNumber
    architecture = if ([Environment]::Is64BitOperatingSystem) { 'x86_64' } else { 'x86' }
    cpuManufacturer = if ($cpu.Manufacturer) { $cpu.Manufacturer.Trim() } else { $null }
    cpuModel = if ($cpu.Name) { $cpu.Name.Trim() } else { $null }
    cpuCores = if ($cpu.NumberOfCores) { [int]$cpu.NumberOfCores } else { $null }
    logicalProcessors = [Environment]::ProcessorCount
    ramTotalMb = $totalMb
    displayCount = $monCount
    primaryResolution = $res
    refreshRateHz = $hz
    batteryPresent = $batPresent
    batteryHealthPct = $null
    networkAdapters = @($net.adapters)
    activeInterface = $net.activeInterface
    bootTimeAt = $bootAt
    appVersion = '1.0.0'
    source = 'tekzow-windows-agent'
  }
}

function Get-TelemetrySnapshot {
  $cpuPct = [Tekzow.WinNative.MonitorEngine]::GetCpuPct()
  $mem = New-Object Tekzow.WinNative.MEMORYSTATUSEX
  $mem.dwLength = [uint32][System.Runtime.InteropServices.Marshal]::SizeOf($mem)
  $totalMb = $null; $availMb = $null; $usedMb = $null; $ramPct = $null
  if ([Tekzow.WinNative.Api]::GlobalMemoryStatusEx([ref]$mem)) {
    $totalMb = [int]($mem.ullTotalPhys / 1MB)
    $availMb = [int]($mem.ullAvailPhys / 1MB)
    $usedMb = [Math]::Max(0, $totalMb - $availMb)
    $ramPct = [double]$mem.dwMemoryLoad
  }

  $sps = New-Object Tekzow.WinNative.SYSTEM_POWER_STATUS
  $batPresent = $null; $batPct = $null; $charging = $null; $acConn = $null; $remMin = $null; $pwr = 'UNKNOWN'
  if ([Tekzow.WinNative.Api]::GetSystemPowerStatus([ref]$sps)) {
    $batPresent = (($sps.BatteryFlag -band 128) -eq 0)
    if ($sps.ACLineStatus -eq 1) { $acConn = $true } elseif ($sps.ACLineStatus -eq 0) { $acConn = $false }
    if ($batPresent -and $sps.BatteryLifePercent -le 100) { $batPct = [int]$sps.BatteryLifePercent }
    $charging = if ($batPresent) { ($sps.ACLineStatus -eq 1) -or (($sps.BatteryFlag -band 8) -ne 0) } else { $null }
    if ($batPresent -and $sps.BatteryLifeTime -gt 0) { $remMin = [int]($sps.BatteryLifeTime / 60) }
    if (-not $batPresent) { $pwr = 'AC_DESKTOP' }
    elseif ($charging) { $pwr = 'CHARGING' }
    elseif ($sps.BatteryLifePercent -le 5 -or ($sps.BatteryFlag -band 4) -ne 0) { $pwr = 'CRITICAL_BATTERY' }
    elseif ($sps.BatteryLifePercent -le 15 -or ($sps.BatteryFlag -band 2) -ne 0) { $pwr = 'LOW_BATTERY' }
    else { $pwr = 'DISCHARGING' }
  }

  $monCount = [Math]::Max(1, [Tekzow.WinNative.Api]::GetSystemMetrics(80))
  $dm = New-Object Tekzow.WinNative.DEVMODEW
  $dm.dmSize = [uint16][System.Runtime.InteropServices.Marshal]::SizeOf($dm)
  $res = if ($gpu.CurrentHorizontalResolution) { "$($gpu.CurrentHorizontalResolution)x$($gpu.CurrentVerticalResolution)" } else { $null }
  $hz = if ($gpu.CurrentRefreshRate -gt 1) { [int]$gpu.CurrentRefreshRate } else { $null }
  if ([Tekzow.WinNative.Api]::EnumDisplaySettingsW($null, -1, [ref]$dm)) {
    if ($dm.dmPelsWidth -gt 0) { $res = "$($dm.dmPelsWidth)x$($dm.dmPelsHeight)" }
    if ($dm.dmDisplayFrequency -gt 1) { $hz = [int]$dm.dmDisplayFrequency }
  }

  $net = [Tekzow.WinNative.MonitorEngine]::GetNetwork()
  $live = [Tekzow.WinNative.MonitorEngine]::PeekLiveCounters()
  $diag = [Tekzow.WinNative.MonitorEngine]::GetDiagnostics()
  $uptimeSec = [long]([Tekzow.WinNative.Api]::GetTickCount64() / 1000)

  $liveKb = [int]$live['keyboardCount']
  $liveClicks = [int]$live['mouseClickCount']
  $liveScrolls = [int]$live['mouseScrollCount']
  $liveMoves = [int]$live['mouseMovementCount']

  return @{
    cpuUsagePct = $cpuPct
    ramTotalMb = $totalMb
    ramAvailableMb = $availMb
    ramUsedMb = $usedMb
    ramUsagePct = $ramPct
    systemUptimeSeconds = $uptimeSec
    batteryPresent = $batPresent
    batteryPercent = $batPct
    batteryHealthPct = $null
    isCharging = $charging
    acConnected = $acConn
    powerStatus = $pwr
    remainingBatteryMin = $remMin
    displayCount = $monCount
    primaryResolution = $res
    refreshRateHz = $hz
    isDisplaySleeping = [bool]$live['isDisplaySleeping']
    isScreenLocked = [bool]$live['isScreenLocked']
    networkConnected = $net.networkConnected
    wifiConnected = $net.wifiConnected
    ethernetConnected = $net.ethernetConnected
    internetReachable = $net.internetReachable
    backendReachable = $net.backendReachable
    backendLatencyMs = $net.backendLatencyMs
    activeInterface = $net.activeInterface
    connectionType = $net.connectionType
    clockDriftMs = 0
    timezoneName = [TimeZoneInfo]::Local.Id
    activeAppName = [Tekzow.WinNative.MonitorEngine]::GetActiveAppName()
    keyboardCount = $liveKb
    mouseClickCount = $liveClicks
    mouseScrollCount = $liveScrolls
    mouseMovementCount = $liveMoves
    lastKeyboardAtMs = [long]$live['lastKeyboardAtMs']
    lastMouseAtMs = [long]$live['lastMouseAtMs']
    activeSeconds = [int]$live['activeSeconds']
    idleSeconds = [int]$live['idleSeconds']
    unclassifiedSeconds = [int]$live['unclassifiedSeconds']
    secondsSinceLastInput = [long]$live['secondsSinceLastInput']
    collectorState = $diag.lifecycleState
    rawInputActive = $diag.rawInputRegistered
    status = if ($live['isCollecting']) { 'collecting' } elseif ($diag.lifecycleState -eq 'ERROR') { 'error' } else { 'available' }
    source = 'tekzow-windows-agent'
    collectedAt = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
  }
}

# Single-instance check: if another Tekzow tracker is already listening on $Port, reuse it cleanly
$mutexCreated = $false
$singletonMutex = New-Object System.Threading.Mutex($true, "Local\TekzowWindowsTracker_$Port", [ref]$mutexCreated)
if (-not $mutexCreated) {
  try {
    $existing = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop
    if ($existing.ok) {
      Write-Host "[tekzow-windows-agent] Tekzow tracker is already running on http://127.0.0.1:$Port (reusing active instance)."
      exit 0
    }
  } catch {
    # Previous instance may be exiting; wait briefly before binding
    Start-Sleep -Milliseconds 600
  }
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try {
  $listener.Start()
} catch [System.Net.HttpListenerException] {
  try {
    $existing = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop
    if ($existing.ok) {
      Write-Host "[tekzow-windows-agent] Existing Tekzow tracker detected on http://127.0.0.1:$Port. No duplicate listener started."
      exit 0
    }
  } catch {
    # Port is occupied by another application
  }
  Write-Warning "[tekzow-windows-agent] Port $Port is already in use by another process ($($_.Exception.Message)). Close conflicting listeners or pass -Port <free_port>."
  exit 1
}
Write-Host "[tekzow-windows-agent] Listening on http://127.0.0.1:$Port (RawInput=$($([Tekzow.WinNative.MonitorEngine]::RawInputRegistered)))"

$pendingTask = $listener.GetContextAsync()

while ($listener.IsListening) {
  $completed = $pendingTask.Wait(100)
  if (-not $completed) { continue }

  $ctx = $pendingTask.Result
  $pendingTask = $listener.GetContextAsync()

  try {
    $origin = $ctx.Request.Headers['Origin']
    if ($origin -and (($allowedOrigins -contains $origin) -or $origin.StartsWith('https://') -or $origin.StartsWith('http://localhost:') -or $origin.StartsWith('http://127.0.0.1:'))) {
      $ctx.Response.Headers.Add('Access-Control-Allow-Origin', $origin)
      $ctx.Response.Headers.Add('Vary', 'Origin')
    } else {
      $ctx.Response.Headers.Add('Access-Control-Allow-Origin', '*')
    }
    $ctx.Response.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    $ctx.Response.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
    $ctx.Response.Headers.Add('Access-Control-Allow-Private-Network', 'true')

    if ($ctx.Request.HttpMethod -eq 'OPTIONS') {
      $ctx.Response.StatusCode = 204
      $ctx.Response.Close()
      continue
    }

    $path = $ctx.Request.Url.AbsolutePath.TrimEnd('/').ToLowerInvariant()
    $payload = $null

    if ($path -eq '/health') {
      $live = [Tekzow.WinNative.MonitorEngine]::PeekLiveCounters()
      $diag = [Tekzow.WinNative.MonitorEngine]::GetDiagnostics()
      $payload = @{
        ok = $true
        installed = $true
        appId = 'com.tekzow.workforce.desktop'
        agent = 'TekzowWindowsAgent'
        version = '2.0.0'
        appVersion = '2.0.0'
        collecting = [bool]$live['isCollecting']
        onBreak = [bool]$live['isOnBreak']
        permissionLost = (-not $diag.rawInputRegistered)
        activeSeconds = [int]$live['activeSeconds']
    idleSeconds = [int]$live['idleSeconds']
    unclassifiedSeconds = [int]$live['unclassifiedSeconds']
    secondsSinceLastInput = [long]$live['secondsSinceLastInput']
        hooksActive = $diag.rawInputRegistered
        lifecycleState = $diag.lifecycleState
      }
    }
    elseif ($path -eq '/diagnostics') {
      $diag = [Tekzow.WinNative.MonitorEngine]::GetDiagnostics()
      $net = [Tekzow.WinNative.MonitorEngine]::GetNetwork()
      $live = [Tekzow.WinNative.MonitorEngine]::PeekLiveCounters()
      $payload = @{
        lifecycleState = $diag.lifecycleState
        rawInputRegistered = $diag.rawInputRegistered
        rawInputKeyboardActive = $diag.rawInputKeyboardActive
        rawInputMouseActive = $diag.rawInputMouseActive
        wtsRegistered = $diag.wtsRegistered
        powerSettingRegistered = $diag.powerSettingRegistered
        initResult = $diag.initResult
        lastError = $diag.lastError
        lastKeyboardAtMs = $diag.lastKeyboardAtMs
        lastMouseAtMs = $diag.lastMouseAtMs
        lastSampleAtMs = $diag.lastSampleAtMs
        lastSystemEventAtMs = $diag.lastSystemEventAtMs
        recoveryCount = $diag.recoveryCount
        liveBucket = $live
        network = $net
      }
    }
    elseif ($path -eq '/inventory') {
      $payload = Get-InventorySnapshot
    }
    elseif ($path -eq '/telemetry') {
      $payload = Get-TelemetrySnapshot
    }
    elseif ($path -eq '/capabilities') {
      $ts = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
      $diag = [Tekzow.WinNative.MonitorEngine]::GetDiagnostics()
      $live = [Tekzow.WinNative.MonitorEngine]::PeekLiveCounters()
      $net = [Tekzow.WinNative.MonitorEngine]::GetNetwork()
      $sps = New-Object Tekzow.WinNative.SYSTEM_POWER_STATUS
      $batCap = 'unavailable'
      if ([Tekzow.WinNative.Api]::GetSystemPowerStatus([ref]$sps)) {
        $batCap = if (($sps.BatteryFlag -band 128) -eq 0) { 'available' } else { 'unsupported' }
      }
      $inputStatus = if (-not $diag.rawInputRegistered) { 'permission_required' } elseif ($live['isCollecting']) { 'collecting' } else { 'available' }
      $payload = @(
        @{ capability = 'keyboard'; status = $inputStatus; detail = 'Win32 RawInput RIDEV_INPUTSINK global key-down count (all tabs & apps, zero text captured)'; checkedAt = $ts },
        @{ capability = 'mouse'; status = $inputStatus; detail = 'Win32 RawInput RIDEV_INPUTSINK global click, scroll & relative motion counts (zero coordinates)'; checkedAt = $ts },
        @{ capability = 'active_app'; status = if ($live['isCollecting']) { 'collecting' } else { 'available' }; detail = 'Win32 GetForegroundWindow process & window title'; checkedAt = $ts },
        @{ capability = 'battery'; status = $batCap; detail = 'Win32 GetSystemPowerStatus + GUID_ACDC_POWER_SOURCE'; checkedAt = $ts },
        @{ capability = 'power_events'; status = if ($diag.powerSettingRegistered) { 'available' } else { 'unavailable' }; detail = 'WM_POWERBROADCAST (Display sleep/wake, Suspend/Resume, AC transition)'; checkedAt = $ts },
        @{ capability = 'display_events'; status = 'available'; detail = 'WM_DISPLAYCHANGE + SM_CMONITORS + GUID_CONSOLE_DISPLAY_STATE'; checkedAt = $ts },
        @{ capability = 'system_performance'; status = 'available'; detail = 'Win32 GetSystemTimes + GlobalMemoryStatusEx + GetTickCount64'; checkedAt = $ts },
        @{ capability = 'windows_session'; status = if ($diag.wtsRegistered) { 'available' } else { 'unavailable' }; detail = 'WTSRegisterSessionNotification + OpenInputDesktop lock detection'; checkedAt = $ts },
        @{ capability = 'network'; status = if ($net.networkConnected) { 'available' } else { 'error' }; detail = "Physical adapters only (Wi-Fi=$($net.wifiConnected), Ethernet=$($net.ethernetConnected), Internet=$($net.internetReachable), Backend=$($net.backendReachable))"; checkedAt = $ts }
      )
    }
    elseif ($path -eq '/events') {
      $evs = [Tekzow.WinNative.MonitorEngine]::DrainEvents()
      $arr = @()
      foreach ($e in $evs) {
        $arr += @{ eventType = $e.eventType; source = $e.source; occurredAtMs = $e.occurredAtMs }
      }
      $payload = $arr
    }
    elseif ($path -eq '/collector/start' -and $ctx.Request.HttpMethod -eq 'POST') {
      $sessId = $null
      try {
        if ($ctx.Request.ContentLength64 -gt 0) {
          $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
          $parsed = ($reader.ReadToEnd()) | ConvertFrom-Json
          if ($parsed.sessionId) { $sessId = [string]$parsed.sessionId }
          if ($parsed.backendHealthUrl) { [Tekzow.WinNative.MonitorEngine]::SetBackendHealthUrl([string]$parsed.backendHealthUrl) }
          if ($parsed.idleThresholdSeconds) { [Tekzow.WinNative.MonitorEngine]::SetIdleThreshold([int]$parsed.idleThresholdSeconds) }
        }
      } catch {}
      [Tekzow.WinNative.MonitorEngine]::StartCollection($sessId)
      $diag = [Tekzow.WinNative.MonitorEngine]::GetDiagnostics()
      $payload = @{ ok = $true; collecting = $true; lifecycleState = $diag.lifecycleState; rawInputRegistered = $diag.rawInputRegistered }
    }
    elseif ($path -eq '/collector/stop' -and $ctx.Request.HttpMethod -eq 'POST') {
      [Tekzow.WinNative.MonitorEngine]::StopCollection()
      $payload = @{ ok = $true; collecting = $false; lifecycleState = 'STOPPED' }
    }
    elseif ($path -eq '/collector/break' -and $ctx.Request.HttpMethod -eq 'POST') {
      $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
      $bodyText = $reader.ReadToEnd()
      $parsed = $bodyText | ConvertFrom-Json
      [Tekzow.WinNative.MonitorEngine]::SetBreak([bool]$parsed.onBreak)
      $payload = @{ ok = $true; onBreak = [bool]$parsed.onBreak }
    }
    elseif ($path -eq '/collector/sample') {
      try {
        if ($ctx.Request.ContentLength64 -gt 0) {
          $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, [System.Text.Encoding]::UTF8)
          $parsed = ($reader.ReadToEnd()) | ConvertFrom-Json
          if ($parsed.idleThresholdSeconds) { [Tekzow.WinNative.MonitorEngine]::SetIdleThreshold([int]$parsed.idleThresholdSeconds) }
        }
      } catch {}
      $tel = Get-TelemetrySnapshot
      $sampled = [Tekzow.WinNative.MonitorEngine]::TakeSampleAndReset()
      $tel['rawInputActive'] = [bool]$sampled['rawInputActive']
      $tel['keyboardCount'] = [int]$sampled['keyboardCount']
      $tel['mouseClickCount'] = [int]$sampled['mouseClickCount']
      $tel['mouseScrollCount'] = [int]$sampled['mouseScrollCount']
      $tel['mouseMovementCount'] = [int]$sampled['mouseMovementCount']
      $tel['osInputEvents'] = [int]$sampled['osInputEvents']
      $tel['activeSeconds'] = [int]$sampled['activeSeconds']
      $tel['idleSeconds'] = [int]$sampled['idleSeconds']
      $tel['unclassifiedSeconds'] = [int]$sampled['unclassifiedSeconds']
      $tel['lastKeyboardAtMs'] = [long]$sampled['lastKeyboardAtMs']
      $tel['lastMouseAtMs'] = [long]$sampled['lastMouseAtMs']
      $tel['secondsSinceLastInput'] = [long]$sampled['secondsSinceLastInput']
      $tel['monotonicElapsedMs'] = [long]$sampled['monotonicElapsedMs']
      $tel['isCollecting'] = [bool]$sampled['isCollecting']
      $tel['isOnBreak'] = [bool]$sampled['isOnBreak']
      $tel['permissionLost'] = [bool]$sampled['permissionLost']
      $tel['isDeviceLocked'] = [bool]$sampled['isDeviceLocked']
      $tel['isDisplaySleeping'] = [bool]$sampled['isDisplaySleeping']
      $tel['isSystemSuspended'] = [bool]$sampled['isSystemSuspended']
      $tel['clockDriftMs'] = [long]$sampled['clockDriftMs']
      $tel['appUsages'] = @($sampled['appUsages'])
      $payload = $tel
    }
    else {
      $ctx.Response.StatusCode = 404
      $ctx.Response.Close()
      continue
    }

    $jsonStr = $payload | ConvertTo-Json -Depth 6 -Compress
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($jsonStr)
    $ctx.Response.ContentType = 'application/json; charset=utf-8'
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $ctx.Response.Close()
  } catch {
    try {
      $errJson = (@{ error = $_.Exception.Message } | ConvertTo-Json -Compress)
      $errBytes = [System.Text.Encoding]::UTF8.GetBytes($errJson)
      $ctx.Response.StatusCode = 500
      $ctx.Response.ContentType = 'application/json; charset=utf-8'
      $ctx.Response.ContentLength64 = $errBytes.Length
      $ctx.Response.OutputStream.Write($errBytes, 0, $errBytes.Length)
      $ctx.Response.Close()
    } catch {}
  }
}
