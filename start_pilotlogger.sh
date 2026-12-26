#!/bin/zsh
cd pilot-logger/backend
/Users/marttiylikoski/web-projects/agy2-projects/SPARK/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001
