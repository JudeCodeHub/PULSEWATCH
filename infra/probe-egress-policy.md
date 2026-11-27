# Probe worker egress policy

PulseWatch uses two independent outbound paths. Database and queue clients use
only `DATABASE_URL` and `REDIS_URL`; these values are never passed to the target
connector. User-controlled monitor, manual-test, and webhook URLs use only the
safe target connector, which validates every A/AAAA answer, rejects nonpublic
addresses, pins the selected address, verifies the peer, ignores proxy
environment variables, and never follows a redirect.

## Required production network boundary

Run probe workers as persistent processes with a dedicated workload identity
and apply these rules before enabling customer probes:

1. Route PostgreSQL and Redis through a private infrastructure path selected
   only by their configured clients. Allow only the exact managed-service
   addresses and ports; never expose this path through a target HTTP transport.
2. Route monitor targets through a separate restricted egress interface or
   gateway. Permit TCP only to public ports 80 and 443. Deny private, loopback,
   link-local, carrier-grade NAT, multicast, reserved, and metadata ranges for
   IPv4 and IPv6. Deny `169.254.169.254` at the workload and egress layers.
3. Permit DNS only to the designated resolver over UDP/TCP 53. Application
   validation of every A and AAAA answer remains mandatory defense in depth.
4. Do not provide `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, or transparent
   proxy routing to probe workers. The pinned connector is the only target path.
5. Deny all other egress by default. API and notification processes receive
   separate, narrowly scoped provider routes and identities.

Workers require database and Redis access for leases and jobs, but those
connections are created outside target execution. A target URL cannot select
the infrastructure route: URL policy permits only HTTP/HTTPS ports 80/443, DNS
policy rejects every nonpublic answer, and the connector verifies the peer is
the validated public address.

## Local development and verification

`compose.yaml` places PostgreSQL, Redis, and Mailpit on the internal
`pulsewatch_infrastructure` bridge and publishes ports only on host loopback.
Applications currently run on the host, so local Compose does not claim
production-grade egress enforcement. Controlled connector tests use injected
resolvers and transports; production SSRF checks are never disabled for local
fixtures.

Before release, verify from the deployed probe-worker identity that public
fixtures on ports 80/443 are reachable while PostgreSQL, Redis, RFC1918/ULA,
loopback, mapped addresses, and provider metadata are unreachable through the
target path. Record the deployed rules and results without credentials or
target secrets.
