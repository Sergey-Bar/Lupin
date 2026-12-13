def app(environ, start_response):
    path = environ.get("PATH_INFO", "")
    if path.startswith("/items"):
        body = b'[{"id": 1, "name": "Ada"}]'
        start_response("200 OK", [("Content-Type", "application/json")])
        return [body]
    start_response("404 Not Found", [("Content-Type", "text/plain")])
    return [b"not found"]
