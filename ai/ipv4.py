"""Run a Python program using IPv4 only:  python ipv4.py pip install ...   or   python ipv4.py script.py

For networks where IPv6 connections hang. It affects this one process and changes nothing on the computer.
"""
import runpy
import socket
import sys

_lookup = socket.getaddrinfo
socket.getaddrinfo = lambda host, port, family=0, *a, **k: _lookup(host, port, socket.AF_INET, *a, **k)

target, sys.argv = sys.argv[1], sys.argv[1:]
if target.endswith(".py"):
    runpy.run_path(target, run_name="__main__")
else:
    runpy.run_module(target, run_name="__main__", alter_sys=True)
