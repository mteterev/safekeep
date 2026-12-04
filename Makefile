.DEFAULT_GOAL := dev
.PHONY: dev dev-down images

# Docker Compose Watch runs the panel and test node.
dev:
	docker compose -f compose.dev.yaml up --build --watch

dev-down:
	docker compose -f compose.dev.yaml down

images:
	docker build --build-context engine=./packages/engine --build-context panel_frontend=./frontend -t safekeep-panel:local ./backend
	docker build --build-context engine=./packages/engine -t safekeep-node:local ./node
