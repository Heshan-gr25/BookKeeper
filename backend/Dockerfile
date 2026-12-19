FROM golang:1.26.12-alpine3.24 AS builder
WORKDIR /app
ENV GOTOOLCHAIN=auto
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /app/bookkeeper-api ./cmd/server

FROM alpine:3.20
RUN apk --no-cache add ca-certificates wget
WORKDIR /app
COPY --from=builder /app/bookkeeper-api /app/bookkeeper-api
COPY --from=builder /app/internal/database/migrations /app/internal/database/migrations
EXPOSE 8080
ENTRYPOINT ["/app/bookkeeper-api"]
