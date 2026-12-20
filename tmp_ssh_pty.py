"""Interactive PTY runner: streams remote command output live. Usage: python tmp_ssh_pty.py <seconds>"""
import sys
import time
import paramiko

LOG = open("tmp_pty_log.txt", "w", encoding="utf-8")

def emit(text: str) -> None:
    sys.stdout.write(text)
    sys.stdout.flush()
    LOG.write(text)
    LOG.flush()

HOST, USER, PASSWORD = "10.0.0.49", "silas", "ProverbsCh.3"
DURATION = int(sys.argv[1]) if len(sys.argv) > 1 else 120
CMD = sys.argv[2] if len(sys.argv) > 2 else "/home/silas/vega/bin/vega devmode login"

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(HOST, username=USER, password=PASSWORD, timeout=20, banner_timeout=60)
chan = client.get_transport().open_session(timeout=30)
chan.get_pty(width=120, height=40)
chan.exec_command(CMD)

start = time.time()
buf = b""
while time.time() - start < DURATION:
    if chan.recv_ready():
        emit(buf.decode("utf-8", "replace"))
        buf = b""
    else:
        time.sleep(0.5)
    if chan.exit_status_ready():
        # drain remaining
        while chan.recv_ready():
            emit(chan.recv(4096).decode("utf-8", "replace"))
        emit(f"\n[exit_status={chan.recv_exit_status()}]\n")
        break
client.close()
