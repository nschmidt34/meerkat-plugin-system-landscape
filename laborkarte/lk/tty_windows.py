"""Terminal eines Programms unter Windows (Pseudokonsole, "ConPTY", ab Windows 10 1809), fuer lk/shell.py. Gegenstueck: lk/tty_posix.py.

Nur ctypes. Jedes Programm laeuft in einem eigenen Job: mit dem Fenster (und spaetestens mit dem Dienst) enden auch seine Kinder."""
import ctypes
import shutil
import subprocess
import threading
import time
from ctypes import wintypes as w

K = ctypes.WinDLL("kernel32", use_last_error=True)
HPCON = w.HANDLE
ATTR_PSEUDOCONSOLE = 0x00020016
EXTENDED_STARTUPINFO, UNICODE_ENVIRONMENT, SUSPENDED = 0x00080000, 0x00000400, 0x00000004
USE_STD_HANDLES, KILL_ON_JOB_CLOSE, EXTENDED_LIMITS, STILL_ACTIVE = 0x100, 0x2000, 9, 259


class COORD(ctypes.Structure):
    _fields_ = [("X", w.SHORT), ("Y", w.SHORT)]


class STARTUPINFO(ctypes.Structure):
    _fields_ = [("cb", w.DWORD), ("lpReserved", w.LPWSTR), ("lpDesktop", w.LPWSTR), ("lpTitle", w.LPWSTR)] + \
        [(n, w.DWORD) for n in ("dwX", "dwY", "dwXSize", "dwYSize", "dwXCountChars", "dwYCountChars", "dwFillAttribute", "dwFlags")] + \
        [("wShowWindow", w.WORD), ("cbReserved2", w.WORD), ("lpReserved2", ctypes.c_void_p),
         ("hStdInput", w.HANDLE), ("hStdOutput", w.HANDLE), ("hStdError", w.HANDLE)]


class STARTUPINFOEX(ctypes.Structure):
    _fields_ = [("StartupInfo", STARTUPINFO), ("lpAttributeList", ctypes.c_void_p)]


class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [("hProcess", w.HANDLE), ("hThread", w.HANDLE), ("dwProcessId", w.DWORD), ("dwThreadId", w.DWORD)]


class BASIC_LIMITS(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_longlong), ("PerJobUserTimeLimit", ctypes.c_longlong), ("LimitFlags", w.DWORD),
                ("MinimumWorkingSetSize", ctypes.c_size_t), ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", w.DWORD),
                ("Affinity", ctypes.c_size_t), ("PriorityClass", w.DWORD), ("SchedulingClass", w.DWORD)]


class LIMITS(ctypes.Structure):
    _fields_ = [("Basic", BASIC_LIMITS), ("IoInfo", ctypes.c_ulonglong * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]


def _sig(name, res, *args):
    f = getattr(K, name)
    f.restype, f.argtypes = res, args


P = ctypes.POINTER
_sig("CreatePipe", w.BOOL, P(w.HANDLE), P(w.HANDLE), ctypes.c_void_p, w.DWORD)
_sig("CreatePseudoConsole", ctypes.c_long, COORD, w.HANDLE, w.HANDLE, w.DWORD, P(HPCON))
_sig("ClosePseudoConsole", None, HPCON)
_sig("InitializeProcThreadAttributeList", w.BOOL, ctypes.c_void_p, w.DWORD, w.DWORD, P(ctypes.c_size_t))
_sig("UpdateProcThreadAttribute", w.BOOL, ctypes.c_void_p, w.DWORD, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_void_p)
_sig("DeleteProcThreadAttributeList", None, ctypes.c_void_p)
_sig("CreateProcessW", w.BOOL, w.LPCWSTR, w.LPWSTR, ctypes.c_void_p, ctypes.c_void_p, w.BOOL, w.DWORD, ctypes.c_void_p, w.LPCWSTR, ctypes.c_void_p, P(PROCESS_INFORMATION))
_sig("CreateJobObjectW", w.HANDLE, ctypes.c_void_p, w.LPCWSTR)
_sig("SetInformationJobObject", w.BOOL, w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD)
_sig("AssignProcessToJobObject", w.BOOL, w.HANDLE, w.HANDLE)
_sig("TerminateJobObject", w.BOOL, w.HANDLE, w.UINT)
_sig("TerminateProcess", w.BOOL, w.HANDLE, w.UINT)
_sig("ResumeThread", w.DWORD, w.HANDLE)
_sig("WaitForSingleObject", w.DWORD, w.HANDLE, w.DWORD)
_sig("GetExitCodeProcess", w.BOOL, w.HANDLE, P(w.DWORD))
_sig("PeekNamedPipe", w.BOOL, w.HANDLE, ctypes.c_void_p, w.DWORD, ctypes.c_void_p, P(w.DWORD), ctypes.c_void_p)
_sig("ReadFile", w.BOOL, w.HANDLE, ctypes.c_void_p, w.DWORD, P(w.DWORD), ctypes.c_void_p)
_sig("WriteFile", w.BOOL, w.HANDLE, ctypes.c_void_p, w.DWORD, P(w.DWORD), ctypes.c_void_p)
_sig("CloseHandle", w.BOOL, w.HANDLE)
_sig("SetConsoleCtrlHandler", w.BOOL, ctypes.c_void_p, w.BOOL)


def _check(ok):
    if not ok:
        raise ctypes.WinError(ctypes.get_last_error())


def program(name):
    """Voller Pfad eines Programms (.exe/.com). Nie .cmd/.bat: die liefen durch eine Shell."""
    found = shutil.which(name)
    return found if found and found.lower().endswith((".exe", ".com")) else None


class Process:
    """Das Noetigste wie subprocess.Popen: pid, poll, wait."""

    def __init__(self, handle, pid):
        self.handle, self.pid, self.returncode = handle, pid, None
        self.lock = threading.Lock()

    def poll(self):
        return self.wait_ms(0)

    def wait_ms(self, ms):
        with self.lock:
            if self.returncode is None and self.handle and K.WaitForSingleObject(self.handle, ms) == 0:
                code = w.DWORD()
                K.GetExitCodeProcess(self.handle, ctypes.byref(code))
                self.returncode = code.value
            return self.returncode

    def wait(self, timeout):
        if self.wait_ms(int(timeout * 1000)) is None:
            raise subprocess.TimeoutExpired("", timeout)
        return self.returncode

    def close(self):
        with self.lock:
            if self.handle:
                K.CloseHandle(self.handle)
                self.handle = None


class Terminal:
    def __init__(self, argv, cols, rows, env, cwd):
        exe = program(argv[0])
        if not exe:
            raise OSError(f"{argv[0]} nicht gefunden")
        self.io = threading.Lock()              # schuetzt die Griffe: nach dem Schliessen benutzt sie niemand mehr
        self.pc_lock = threading.Lock()
        self.fd, self.pc, self.job = 0, None, None
        in_read, in_write, out_read, out_write = w.HANDLE(), w.HANDLE(), w.HANDLE(), w.HANDLE()
        _check(K.CreatePipe(ctypes.byref(in_read), ctypes.byref(in_write), None, 0))
        _check(K.CreatePipe(ctypes.byref(out_read), ctypes.byref(out_write), None, 0))
        self.input, self.output = in_write, out_read
        try:
            self._start(exe, argv, cols, rows, env, cwd, in_read, out_write)
        except Exception:
            self._hang_up()
            for h in (in_write, out_read, self.job):
                if h:
                    K.CloseHandle(h)
            raise
        finally:
            K.CloseHandle(in_read)              # die Pseudokonsole hat ihre eigenen
            K.CloseHandle(out_write)

    def _start(self, exe, argv, cols, rows, env, cwd, in_read, out_write):
        pc = HPCON()
        result = K.CreatePseudoConsole(COORD(cols, rows), in_read, out_write, 0, ctypes.byref(pc))
        if result:
            raise OSError(f"CreatePseudoConsole: {result & 0xFFFFFFFF:#010x}")
        self.pc = pc
        size = ctypes.c_size_t()
        K.InitializeProcThreadAttributeList(None, 1, 0, ctypes.byref(size))
        attributes = ctypes.create_string_buffer(size.value)
        _check(K.InitializeProcThreadAttributeList(attributes, 1, 0, ctypes.byref(size)))
        try:
            _check(K.UpdateProcThreadAttribute(attributes, 0, ATTR_PSEUDOCONSOLE, pc, ctypes.sizeof(HPCON), None, None))
            startup = STARTUPINFOEX()
            startup.StartupInfo.cb = ctypes.sizeof(startup)
            # Leere Standardgriffe: sonst erbt das Kind die umgeleiteten des Dienstes (Protokolldatei) statt der Pseudokonsole
            startup.StartupInfo.dwFlags = USE_STD_HANDLES
            startup.lpAttributeList = ctypes.cast(attributes, ctypes.c_void_p)
            block = ctypes.create_unicode_buffer("".join(f"{k}={v}\0" for k, v in sorted(env.items(), key=lambda kv: kv[0].upper())) + "\0")
            line = ctypes.create_unicode_buffer(subprocess.list2cmdline([exe, *argv[1:]]))
            made = PROCESS_INFORMATION()
            # "Strg+C ignorieren" wird vererbt (Dienste ohne Konsole haben es oft): sonst liesse sich im Fenster nichts abbrechen
            K.SetConsoleCtrlHandler(None, False)
            _check(K.CreateProcessW(exe, line, None, None, False, EXTENDED_STARTUPINFO | UNICODE_ENVIRONMENT | SUSPENDED,
                                    block, cwd, ctypes.byref(startup), ctypes.byref(made)))
        finally:
            K.DeleteProcThreadAttributeList(attributes)
        try:
            self.job = K.CreateJobObjectW(None, None)
            _check(self.job)
            limits = LIMITS()
            limits.Basic.LimitFlags = KILL_ON_JOB_CLOSE
            _check(K.SetInformationJobObject(self.job, EXTENDED_LIMITS, ctypes.byref(limits), ctypes.sizeof(limits)))
            _check(K.AssignProcessToJobObject(self.job, made.hProcess))
            K.ResumeThread(made.hThread)
        except OSError:
            K.TerminateProcess(made.hProcess, 1)
            K.CloseHandle(made.hProcess)
            raise
        finally:
            K.CloseHandle(made.hThread)
        self.proc = Process(made.hProcess, made.dwProcessId)

    def _hang_up(self):
        with self.pc_lock:
            pc, self.pc = self.pc, None
        if pc:
            K.ClosePseudoConsole(pc)

    def read(self, timeout):
        """Bytes, None (noch nichts) oder b"" (zu Ende). Nur der Lese-Faden ruft das auf."""
        end = time.monotonic() + timeout
        while True:
            waiting = w.DWORD()
            if not K.PeekNamedPipe(self.output, None, 0, None, ctypes.byref(waiting), None):
                return b""
            if waiting.value:
                buf, got = ctypes.create_string_buffer(65536), w.DWORD()
                if not K.ReadFile(self.output, buf, min(waiting.value, len(buf)), ctypes.byref(got), None):
                    return b""
                return buf.raw[:got.value] or None
            if self.pc and self.proc.poll() is not None:
                # Programm zu Ende: die Pseudokonsole schliessen, dabei weiterlesen (aeltere Windows warten auf den Leser)
                threading.Thread(target=self._hang_up, daemon=True).start()
            if time.monotonic() >= end:
                return None
            time.sleep(.015)

    def write(self, data):
        with self.io:
            if self.input is None:
                raise OSError("zu")
            done = w.DWORD()
            _check(K.WriteFile(self.input, data[:4096], min(len(data), 4096), ctypes.byref(done), None))
            return done.value

    def end(self):
        """Das Programm samt seinen Kindern beenden; der Lese-Faden liest dabei weiter."""
        with self.io:
            if self.job:
                K.TerminateJobObject(self.job, 1)
        self._hang_up()
        try:
            self.proc.wait(2)
        except subprocess.TimeoutExpired:
            pass

    def release(self):
        """Nur der Lese-Faden, als Letztes."""
        self._hang_up()
        with self.io:
            for h in (self.input, self.output, self.job):
                if h:
                    K.CloseHandle(h)
            self.input = self.output = self.job = None
            self.fd = -1
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            pass
        self.proc.close()
