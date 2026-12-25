# Runs one command inside a real terminal (a pty) and relays what it prints.
# nogif uses this on macOS and Linux so that programs behave exactly as they
# do when a person runs them: colours on, spinners and progress bars moving.
#
# usage: ptyhelper.py ROWS COLS command [args...]

import fcntl
import os
import select
import signal
import struct
import sys
import termios
import time


def write_all(fd, data):
    while data:
        try:
            n = os.write(fd, data)
        except InterruptedError:
            continue
        data = data[n:]


def main():
    rows, cols = int(sys.argv[1]), int(sys.argv[2])
    argv = sys.argv[3:]
    master, slave = os.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    pid = os.fork()
    if pid == 0:
        try:
            os.setsid()
            try:
                fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
            except OSError:
                pass
            os.dup2(slave, 0)
            os.dup2(slave, 1)
            os.dup2(slave, 2)
            os.close(master)
            if slave > 2:
                os.close(slave)
            os.execvp(argv[0], argv)
        except Exception:
            pass
        os._exit(127)

    os.close(slave)

    # When nogif gives up waiting, stop the command and everything it started.
    def stop(signum, frame):
        try:
            os.killpg(pid, signal.SIGKILL)
        except OSError:
            pass
        os._exit(124)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    stdin_open = True
    status = None
    exited_at = None
    while True:
        watch = [master, 0] if stdin_open else [master]
        try:
            ready, _, _ = select.select(watch, [], [], 0.05)
        except InterruptedError:
            continue
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                data = b""
            if not data:
                break
            try:
                write_all(1, data)
            except OSError:
                break
        if stdin_open and 0 in ready:
            try:
                keys = os.read(0, 4096)
            except OSError:
                keys = b""
            if not keys:
                stdin_open = False
            else:
                try:
                    write_all(master, keys)
                except OSError:
                    stdin_open = False
        if status is None:
            try:
                done, st = os.waitpid(pid, os.WNOHANG)
            except ChildProcessError:
                done, st = pid, 0
            if done:
                status = st
                exited_at = time.monotonic()
        elif master not in ready and time.monotonic() - exited_at > 0.15:
            # The command is finished and the terminal has gone quiet. Anything
            # it left running in the background does not keep the demo waiting.
            break

    if status is None:
        try:
            _, status = os.waitpid(pid, 0)
        except ChildProcessError:
            status = 0
    if os.WIFEXITED(status):
        code = os.WEXITSTATUS(status)
    elif os.WIFSIGNALED(status):
        code = 128 + os.WTERMSIG(status)
    else:
        code = 1
    sys.exit(code)


if __name__ == "__main__":
    main()
