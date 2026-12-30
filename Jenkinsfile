def promote(String target) {
    withCredentials([file(credentialsId: 'gather-kubeconfig', variable: 'KUBE_FILE')]) {
        withEnv(["KUBECONFIG=${KUBE_FILE}", "TARGET_ENV=${target}"]) {
            sh 'bash deploy/scripts/deploy.sh "$TARGET_ENV" "$FRONTEND_REF" "$BACKEND_REF"'
        }
    }
}

pipeline {
    agent { label 'gather-linux' }
    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
        timestamps()
        timeout(time: 120, unit: 'MINUTES')
        buildDiscarder(logRotator(numToKeepStr: '15'))
    }
    triggers { githubPush() }
    parameters {
        string(name: 'DOCKERHUB_USER', defaultValue: '', description: 'Account owning the two private repositories')
        string(name: 'NODE_IMAGE', defaultValue: 'node:22-bookworm-slim', description: 'Resolve to a reviewed @sha256 digest for the final demo')
        string(name: 'NGINX_IMAGE', defaultValue: 'nginxinc/nginx-unprivileged:stable-alpine', description: 'Resolve to a reviewed @sha256 digest')
        string(name: 'SCANNER_IMAGE', defaultValue: '', description: 'Reviewed sonarsource/sonar-scanner-cli@sha256:...')
        string(name: 'TRIVY_IMAGE', defaultValue: '', description: 'Reviewed aquasec/trivy@sha256:...')
        booleanParam(name: 'DEPLOY_PROD', defaultValue: false, description: 'Request production promotion after TEST passes')
    }
    stages {
        stage('Checkout') {
            steps {
                checkout scm
                script {
                    if (!(params.DOCKERHUB_USER ==~ /[a-z0-9][a-z0-9_-]+/)) { error('Set a valid Docker Hub username') }
                    ['SCANNER_IMAGE','TRIVY_IMAGE'].each { key ->
                        if (!(params[key] ==~ /[a-zA-Z0-9.\/_:-]+@sha256:[a-f0-9]{64}/)) { error("Set a digest-pinned ${key}") }
                    }
                    ['NODE_IMAGE','NGINX_IMAGE'].each { key ->
                        if (!(params[key] ==~ /[a-zA-Z0-9.\/@:_-]+/)) { error("Invalid ${key}") }
                    }
                    env.RELEASE_SHA = sh(script: 'git rev-parse HEAD', returnStdout: true).trim()
                    env.CI_NET = "gather-ci-${env.BUILD_NUMBER}"
                    env.CI_PG = "gather-pg-${env.BUILD_NUMBER}"
                }
            }
        }
        stage('Tests and coverage') {
            steps {
                withEnv(["NODE_IMAGE=${params.NODE_IMAGE}"]) {
                    sh '''#!/usr/bin/env bash
set -euo pipefail
docker network create "$CI_NET"
docker run -d --name "$CI_PG" --network "$CI_NET" --network-alias pg-ci \
  -e POSTGRES_PASSWORD=ci-disposable-only -e POSTGRES_DB=gather_test postgres:16-bookworm
# Password belongs only to an unpublished disposable test database.
ready=false
for attempt in $(seq 1 30); do
  if docker exec "$CI_PG" pg_isready -U postgres -d gather_test; then ready=true; break; fi
  sleep 2
done
test "$ready" = true
docker run --rm --network "$CI_NET" --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
  -e TEST_DATABASE_URL=postgresql://postgres:ci-disposable-only@pg-ci:5432/gather_test \
  -v "$PWD:/workspace" -w /workspace "$NODE_IMAGE" \
  sh -c 'npm ci && npm run lint && npm run test:ci && npm run build'
docker rm -f "$CI_PG"
docker network rm "$CI_NET"
'''
                }
            }
        }
        stage('SonarQube analysis') {
            steps {
                withSonarQubeEnv('gather-sonar') {
                    withEnv(["SCANNER_IMAGE=${params.SCANNER_IMAGE}"]) {
                        sh '''#!/usr/bin/env bash
set -euo pipefail
set +x
docker run --rm --network host --user "$(id -u):$(id -g)" \
  -e SONAR_HOST_URL -e SONAR_TOKEN="$SONAR_AUTH_TOKEN" -e SONAR_USER_HOME=/tmp/sonar \
  -v "$PWD:/usr/src" -w /usr/src "$SCANNER_IMAGE" \
  -Dsonar.projectVersion="$RELEASE_SHA"
'''
                    }
                }
            }
        }
        stage('Quality gate') {
            steps { timeout(time: 10, unit: 'MINUTES') { waitForQualityGate abortPipeline: true } }
        }
        stage('Build two images') {
            steps {
                withEnv(["DOCKERHUB_USER=${params.DOCKERHUB_USER}","NODE_IMAGE=${params.NODE_IMAGE}","NGINX_IMAGE=${params.NGINX_IMAGE}"]) {
                    sh '''#!/usr/bin/env bash
set -euo pipefail
docker build --pull --build-arg NODE_IMAGE="$NODE_IMAGE" --build-arg NGINX_IMAGE="$NGINX_IMAGE" \
  -f deploy/docker/frontend.Dockerfile -t "$DOCKERHUB_USER/gather-frontend:git-$RELEASE_SHA" .
docker build --pull --build-arg NODE_IMAGE="$NODE_IMAGE" \
  -f deploy/docker/backend.Dockerfile -t "$DOCKERHUB_USER/gather-backend:git-$RELEASE_SHA" .
'''
                }
            }
        }
        stage('Image vulnerability gate') {
            steps {
                withEnv(["DOCKERHUB_USER=${params.DOCKERHUB_USER}","TRIVY_IMAGE=${params.TRIVY_IMAGE}"]) {
                    sh '''#!/usr/bin/env bash
set -euo pipefail
for component in frontend backend; do
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock \
    -v "$PWD/reports:/reports" -v gather-trivy-cache:/root/.cache/ \
    "$TRIVY_IMAGE" image --severity HIGH,CRITICAL --exit-code 1 \
    --format json --output "/reports/$component-trivy.json" \
    "$DOCKERHUB_USER/gather-$component:git-$RELEASE_SHA"
done
'''
                }
            }
        }
        stage('Publish immutable release') {
            steps {
                withCredentials([usernamePassword(credentialsId: 'dockerhub-push', usernameVariable: 'REGISTRY_USER', passwordVariable: 'REGISTRY_TOKEN')]) {
                    withEnv(["DOCKERHUB_USER=${params.DOCKERHUB_USER}"]) {
                        sh '''#!/usr/bin/env bash
set -euo pipefail
set +x
temporary="$(mktemp -d)"
trap 'rm -rf -- "$temporary"' EXIT
export DOCKER_CONFIG="$temporary"
printf '%s' "$REGISTRY_TOKEN" | docker login --username "$REGISTRY_USER" --password-stdin
for component in frontend backend; do
 docker push "$DOCKERHUB_USER/gather-$component:git-$RELEASE_SHA"
 docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' \
   "$DOCKERHUB_USER/gather-$component:git-$RELEASE_SHA" \
   | grep "^$DOCKERHUB_USER/gather-$component@sha256:" | head -n 1 > "reports/$component-image.txt"
done
printf 'COMMIT=%s\\n' "$RELEASE_SHA" > reports/source.env
'''
                    }
                }
                script {
                    env.FRONTEND_REF = readFile('reports/frontend-image.txt').trim()
                    env.BACKEND_REF = readFile('reports/backend-image.txt').trim()
                    if (!env.FRONTEND_REF || !env.BACKEND_REF) { error('Image digests were not recorded') }
                }
            }
        }
        stage('Deploy DEV and smoke test') { steps { script { promote('dev') } } }
        stage('Promote TEST and smoke test') { steps { script { promote('test') } } }
        stage('Approve PROD') {
            when { expression { params.DEPLOY_PROD } }
            steps { timeout(time: 15, unit: 'MINUTES') { input message: 'Promote tested image digests to PROD?', submitter: 'release-manager' } }
        }
        stage('Promote PROD and smoke test') {
            when { expression { params.DEPLOY_PROD } }
            steps { script { promote('prod') } }
        }
    }
    post {
        always {
            junit testResults: 'reports/junit.xml', allowEmptyResults: true
            archiveArtifacts artifacts: 'reports/**,coverage/lcov.info', allowEmptyArchive: true, fingerprint: true
            sh '''#!/usr/bin/env bash
set +e
if [ -n "${CI_PG:-}" ]; then docker rm -f "$CI_PG" >/dev/null 2>&1; fi
if [ -n "${CI_NET:-}" ]; then docker network rm "$CI_NET" >/dev/null 2>&1; fi
'''
        }
    }
}
