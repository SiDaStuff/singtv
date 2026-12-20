#!/usr/bin/env python3
"""Temporary SSH helper for Sing TV diagnosis. DELETE AFTER USE (contains device credentials)."""
import sys
import paramiko

HOST = "10.0.0.49"
USER = "silas"
PASSWORD = "ProverbsCh.3"


def main() -> int:
    if len(sys.argv) >= 3 and sys.argv[1] == "-f":
        with open(sys.argv[2], "r", encoding="utf-8") as f:
            cmds = [f.read()]
    else:
        cmds = sys.argv[1:]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    import time
    last_err = None
    for attempt in range(6):
        try:
            client.connect(HOST, username=USER, password=PASSWORD, timeout=20, banner_timeout=60)
            break
        except Exception as e:  # noqa: BLE001
            last_err = e
            print(f"[retry {attempt + 1}/6] connect failed: {e}", file=sys.stderr)
            client = paramiko.SSHClient()
            client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
            time.sleep(10)
    else:
        print(f"FATAL: could not connect: {last_err}", file=sys.stderr)
        return 2
    rc_total = 0
    for cmd in cmds:
        stdin, stdout, stderr = client.exec_command(cmd, timeout=180)
        out = stdout.read().decode("utf-8", "replace")
        err = stderr.read().decode("utf-8", "replace")
        rc = stdout.channel.recv_exit_status()
        print(f"=== CMD: {cmd} (rc={rc})")
        if out:
            print(out)
        if err:
            print("STDERR:", err)
        rc_total = rc_total or rc
    client.close()
    return rc_total


if __name__ == "__main__":
    sys.exit(main())
