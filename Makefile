.DEFAULT_GOAL := help
PORT ?= 8080

.PHONY: help install dev lint lint-fix format format-check test check build preview clean ci deploy deploy-s3

help: ## Показать команды
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  %-15s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Установить зависимости из package-lock.json
	npm ci --include=dev

dev: ## Запустить Eleventy и Parcel с отслеживанием изменений
	npm run dev

lint: ## Проверить JavaScript
	npm run lint

lint-fix: ## Применить безопасные исправления линтера
	npm run lint:fix

format: ## Отформатировать JavaScript
	npm run format

format-check: ## Проверить форматирование
	npm run format:check

test: ## Запустить тесты Node.js
	npm test

check: ## Проверить стиль, линтер и тесты как в CI
	npm run check

build: ## Создать чистую production-сборку в build/
	rm -rf build
	npm run prod
	test -s build/index.html

preview: ## Открыть локальный HTTP-сервер для build/ (PORT=8080)
	@test -s build/index.html || { echo 'Сначала выполните make build.' >&2; exit 1; }
	python3 -m http.server $(PORT) --bind 127.0.0.1 --directory build

clean: ## Удалить build/ и кеш Parcel
	rm -rf build .parcel-cache

ci: install ## Установить зависимости, выполнить проверки и собрать сайт
	$(MAKE) check
	$(MAKE) build

deploy: ## Опубликовать готовую сборку в DEPLOY_ROOT
	./bin/deploy

deploy-s3: ## Запустить прежнюю публикацию через S3 при ENABLE_S3=true
	./bin/deploy-s3
