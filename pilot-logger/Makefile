.PHONY: backend frontend seed test build

PYTHON ?= ../../backend/.venv/bin/python

backend:
	cd backend && AUTO_SEED_DEMO_DATA=true $(PYTHON) -m uvicorn app.main:app --reload --port 8001

frontend:
	cd frontend && npm run dev

seed:
	cd backend && $(PYTHON) -m app.seed

test:
	cd backend && $(PYTHON) -m pytest -v

build:
	cd frontend && npm run build
