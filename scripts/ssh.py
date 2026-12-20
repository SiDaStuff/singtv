"""Shared SSH/SFTP helper for Sing TV deployment to the Linux build VM.

Uses paramiko (same approach as the earlier tmp_ssh_helper.py). Credentials
come from the SSH_* environment variables so this file never stores secrets.

Usage (from PowerShell):
    python scripts/ssh.py run <command...>
    python scripts/ssh.py put <local> <remote>
    python scripts/ssh.py status
"""
import os
import sys
import time

HOST = os.environ.get("SSH_HOST", "10.0.0.49")
USER = os.environ.get("SSH_USER", "silas")
PASSWORD = os.environ.get("SSH_PASSWORD", "")

import paramiko  # noqa: E402


def connect():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    last_err = None
    for attempt in range(6):
        try:
            client.connect(
                HOST, username=USER, password=PASSWORD,
                timeout=20, banner_timeout=60,
            )
            return client
        except Exception as e:  # noqa: BLE001
            last_err = e
            print(f"[retry {attempt + 1}/6] connect failed: {e}", file=sys.stderr)
            client = paramiko.SSHClient()
            client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
            time.sleep(10)
    print(f"FATAL: could not connect: {last_err}", file=sys.stderr)
    sys.exit(2)


def run(client, cmd, timeout=1800):
    stdin, stdout, stderr = client.exec_command(cmd, timeout=timeout)
    out = stdout.read().decode("utf-8", "replace")
    err = stderr.read().decode("utf-8", "replace")
    rc = stdout.channel.recv_exit_status()
    return rc, out, err


def main():
    if not PASSWORD:
        print("FATAL: set SSH_PASSWORD env var.", file=sys.stderr)
        sys.exit(2)
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    mode = sys.argv[1]

    if mode == "run":
        cmd = " ".join(sys.argv[2:])
        c = connect()
        rc, out, err = run(c, cmd)
        if out:
            print(out)
        if err:
            print("STDERR:", err)
        c.close()
        sys.exit(rc)

    if mode == "put":
        local, remote = sys.argv[2], sys.argv[3]
        c = connect()
        c.open_sftp().put(local, remote)
        print(f"uploaded {local} -> {remote}")
        c.close()
        sys.exit(0)

    if mode == "status":
        c = connect()
        checks = {
            "whoami": "whoami",
            "node": "node --version 2>/dev/null || echo MISSING",
            "project": "test -d ~/singtv && echo PRESENT || echo MISSING",
            "home": "echo $HOME && ls -d ~/singtv ~/vega/bin 2>/dev/null",
            "adb": "command -v adb && adb version 2>/dev/null || echo MISSING",
            "adb_devices": "adb devices 2>/dev/null || echo MISSING",
        }
        for name, cmd in checks.items():
            rc, out, err = run(c, cmd)
            print(f"--- {name} (rc={rc})")
            if out.strip():
                print(out.strip())
            if err.strip():
                print("STDERR:", err.strip())
        c.close()
        sys.exit(0)

    print("unknown mode", mode, file=sys.stderr)
    sys.exit(1)


if __name__ == "__main__":
    main()