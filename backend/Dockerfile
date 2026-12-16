FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /hardwire ./cmd/hardwire

FROM alpine:3.23
RUN apk add --no-cache ca-certificates
COPY --from=build /hardwire /usr/local/bin/hardwire
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/hardwire"]
