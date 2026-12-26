.PHONY: up down migrate migrate-playground seed seed-live seed-playground test test-e2e backend frontend run-chaser backup

up:
	docker compose up -d

down:
	docker compose down

migrate:
	cd backend && uv run alembic upgrade head

migrate-playground:
	cd backend && uv run python -c "import asyncio; from app.seed import ensure_playground_database_exists; asyncio.run(ensure_playground_database_exists())" && uv run alembic -x db=playground upgrade head

seed: migrate-playground
	cd backend && uv run python -m app.seed --mode all

seed-live:
	cd backend && uv run python -m app.seed --mode live

seed-playground: migrate-playground
	cd backend && uv run python -m app.seed --mode playground --clean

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
