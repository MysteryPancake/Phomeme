#!/bin/sh
# Serves Phomeme on this computer and opens it in the browser. Needs Python
# Start it with "sh run.sh"
cd "$(dirname "$0")" || exit 1
url="http://localhost:8000"
# Wait a second, so the server is ready before the browser asks for the page
if [ "$(uname)" = "Darwin" ]; then
	(sleep 1; open "$url") &
else
	(sleep 1; xdg-open "$url") &
fi
exec python3 -m http.server 8000 --bind 127.0.0.1
