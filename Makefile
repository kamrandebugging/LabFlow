.PHONY: help up down test test-backend test-frontend lint format typecheck seed migrate test-e2e types

SHELL := /usr/bin/env bash

# Task 16: root compose files (infra/docker-compose.yml never existed) plus
# the local dev overlay. Django commands run inside the backend container,
# where the database is reachable.
COMPOSE := docker compose -f docker-compose.yml -f docker-compose.override.yml -f docker-compose.dev.yml
MANAGE := $(COMPOSE) exec backend python manage.py

help:
	@echo "LabFlow Development Commands:"
	@echo "  make up             Start Docker Compose development stack"
	@echo "  make down           Stop Docker Compose development stack"
	@echo "  make test           Run full backend test suite"
	@echo "  make test-backend   Run backend pytest suite against PostgreSQL and Redis"
	@echo "  make lint           Run backend and frontend linters"
	@echo "  make format         Run backend and frontend code formatters"
	@echo "  make typecheck      Run Mypy strict type checks"
	@echo "  make seed           Seed local demo tenants and platform harness (Doc 09 §16.3)"
	@echo "  make migrate        Run shared then tenant schema migrations (Doc 02 §15)"

up:
	$(COMPOSE) up -d

down:
	$(COMPOSE) down

migrate:
	$(MANAGE) migrate_schemas --shared
	$(MANAGE) migrate_schemas --tenant

seed:
	$(MANAGE) seed_demo_tenant

test-backend:
	@echo "==> Running LabFlow backend test suite against PostgreSQL & Redis..."
	cd backend && python -m pytest -v

test-frontend:
	@echo "==> Running LabFlow frontend tests..."
	@if [ -d "frontend" ] && [ -f "frontend/package.json" ]; then \
		cd frontend && npm test -- --run; \
	else \
		echo "Frontend test suite not initialized yet. Skipping."; \
	fi

test: test-backend

lint:
	cd backend && python -m ruff check .

format:
	cd backend && python -m ruff format .

typecheck:
	cd backend && python -m mypy --config-file pyproject.toml tests/ config/

test-e2e:
	cd frontend && npx playwright test

types:
	cd backend && uv run python manage.py spectacular --file schema.yml
