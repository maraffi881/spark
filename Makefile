.PHONY: up down migrate seed test test-e2e backend frontend run-chaser backup

up:
	docker compose up -d

down:
	docker compose down

migrate:
	cd backend && uv run alembic upgrade head

seed:
	cd backend && uv run python -m app.seed

test:
	cd backend && uv run pytest -v

test-e2e:
	cd frontend && npm run test:e2e

backend:
	cd backend && uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000

frontend:
	cd frontend && npm run dev

run-chaser:
	cd backend && uv run python -m app.cli.run_chaser

backup:
	./scripts/backup_postgres.sh --verify
