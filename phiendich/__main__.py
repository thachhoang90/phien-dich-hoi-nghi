import os

import uvicorn

if __name__ == "__main__":
    uvicorn.run("phiendich.asgi:app", host=os.environ.get("PD_HOST", "0.0.0.0"),
                port=int(os.environ.get("PD_PORT", "8080")), proxy_headers=True, forwarded_allow_ips="*")
