from urllib.parse import urlsplit

CHUNK = 256 * 1024


def endpoint(value, *, allow_http=False):
    parsed = urlsplit(value)
    schemes = {"https", "http"} if allow_http else {"https"}
    if (
        parsed.scheme not in schemes
        or not parsed.hostname
        or parsed.username is not None
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError(
            "use an HTTPS endpoint without embedded credentials or query parameters"
        )
    _ = parsed.port
    return value.rstrip("/")
