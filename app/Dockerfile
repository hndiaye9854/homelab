# syntax=docker/dockerfile:1

# 1. Compilation : un seul binaire statique, qui contient aussi le site.
FROM golang:1.27.5-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY web ./web
ARG VERSION=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /friday-deploy .

# 2. Image finale : ni shell ni gestionnaire de paquets, utilisateur non root.
FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /friday-deploy /friday-deploy
EXPOSE 8080 9090
USER 65532:65532
ENTRYPOINT ["/friday-deploy"]
