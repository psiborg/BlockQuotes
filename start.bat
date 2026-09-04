@echo off
echo Starting App...
start "" http://localhost:5903
python -m http.server 5903
