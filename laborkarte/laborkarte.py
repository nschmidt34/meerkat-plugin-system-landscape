#!/usr/bin/env python3
"""Startskript: python3 laborkarte.py [--port 8790] [--lan]"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lk.main import main

main()
