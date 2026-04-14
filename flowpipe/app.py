"""FlowPipe — FastAPI application for visual AI workflow execution."""

from __future__ import annotations

import asyncio
import json
import os
import re
import uuid
from pathlib import Path
from typing import Any

import click
import httpx
import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.templating import Jinja2Templates

from flowpipe import __version__

BASE_DIR = Path(__file__).parent
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"
WORKFLOWS_DIR = Path("workflows")

app = FastAPI(title="FlowPipe", version=__version__)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
templates = Jinja2Templates(directory=str(TEMPLATES_DIR))


# ─── Pages ───

@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    return templates.TemplateResponse(
        request=request,
        name="index.html",
        context={"version": __version__},
    )


# ─── Workflow CRUD ───

@app.get("/api/workflows")
async def list_workflows():
    WORKFLOWS_DIR.mkdir(exist_ok=True)
    workflows = []
    for f in sorted(WORKFLOWS_DIR.glob("*.json")):
        try:
            data = json.loads(f.read_text())
            workflows.append({
                "id": f.stem,
                "name": data.get("name", f.stem),
                "description": data.get("description", ""),
                "node_count": len(data.get("nodes", [])),
                "modified": f.stat().st_mtime,
            })
        except Exception:
            pass
    return JSONResponse(workflows)


@app.get("/api/workflows/{workflow_id}")
async def get_workflow(workflow_id: str):
    f = WORKFLOWS_DIR / f"{workflow_id}.json"
    if not f.exists():
        return JSONResponse({"error": "Not found"}, status_code=404)
    return JSONResponse(json.loads(f.read_text()))


@app.post("/api/workflows")
async def save_workflow(request: Request):
    WORKFLOWS_DIR.mkdir(exist_ok=True)
    data = await request.json()
    wid = data.get("id") or uuid.uuid4().hex[:12]
    data["id"] = wid
    f = WORKFLOWS_DIR / f"{wid}.json"
    f.write_text(json.dumps(data, indent=2))
    return JSONResponse({"id": wid, "ok": True})


@app.delete("/api/workflows/{workflow_id}")
async def delete_workflow(workflow_id: str):
    f = WORKFLOWS_DIR / f"{workflow_id}.json"
    if f.exists():
        f.unlink()
        return JSONResponse({"ok": True})
    return JSONResponse({"error": "Not found"}, status_code=404)


# ─── Node Execution ───

@app.post("/api/execute")
async def execute_workflow(request: Request):
    """Execute an entire workflow graph."""
    data = await request.json()
    nodes = data.get("nodes", [])
    edges = data.get("edges", [])
    settings = data.get("settings", {})

    try:
        result = await run_workflow(nodes, edges, settings)
        return JSONResponse({"ok": True, "results": result})
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=500)


@app.post("/api/execute-node")
async def execute_single_node(request: Request):
    """Execute a single node with given inputs."""
    data = await request.json()
    node_type = data.get("type", "")
    config = data.get("config", {})
    inputs = data.get("inputs", {})
    settings = data.get("settings", {})

    try:
        result = await execute_node(node_type, config, inputs, settings)
        return JSONResponse({"ok": True, "result": result})
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=500)


# ─── Templates ───

@app.get("/api/templates")
async def list_templates():
    return JSONResponse(BUILTIN_TEMPLATES)


BUILTIN_TEMPLATES = [
    {
        "id": "summarize",
        "name": "Text Summarizer",
        "description": "Summarize long text using an LLM",
        "nodes": [
            {"id": "n1", "type": "text-input", "x": 80, "y": 200, "config": {"label": "Input Text", "value": ""}},
            {"id": "n2", "type": "prompt-template", "x": 350, "y": 200, "config": {"label": "Prompt", "template": "Summarize the following text in 3 bullet points:\n\n{{input}}"}},
            {"id": "n3", "type": "llm-claude", "x": 650, "y": 200, "config": {"label": "Claude", "model": "claude-sonnet-4-20250514"}},
            {"id": "n4", "type": "output", "x": 950, "y": 200, "config": {"label": "Summary"}},
        ],
        "edges": [
            {"from": "n1", "fromPort": "out", "to": "n2", "toPort": "input"},
            {"from": "n2", "fromPort": "out", "to": "n3", "toPort": "prompt"},
            {"from": "n3", "fromPort": "out", "to": "n4", "toPort": "in"},
        ],
    },
    {
        "id": "translate",
        "name": "Multi-Language Translator",
        "description": "Translate text to multiple languages in parallel",
        "nodes": [
            {"id": "n1", "type": "text-input", "x": 80, "y": 250, "config": {"label": "Source Text", "value": ""}},
            {"id": "n2", "type": "prompt-template", "x": 380, "y": 100, "config": {"label": "To Korean", "template": "Translate to Korean:\n\n{{input}}"}},
            {"id": "n3", "type": "prompt-template", "x": 380, "y": 250, "config": {"label": "To Japanese", "template": "Translate to Japanese:\n\n{{input}}"}},
            {"id": "n4", "type": "prompt-template", "x": 380, "y": 400, "config": {"label": "To Spanish", "template": "Translate to Spanish:\n\n{{input}}"}},
            {"id": "n5", "type": "llm-openai", "x": 680, "y": 100, "config": {"label": "GPT", "model": "gpt-4o-mini"}},
            {"id": "n6", "type": "llm-openai", "x": 680, "y": 250, "config": {"label": "GPT", "model": "gpt-4o-mini"}},
            {"id": "n7", "type": "llm-openai", "x": 680, "y": 400, "config": {"label": "GPT", "model": "gpt-4o-mini"}},
            {"id": "n8", "type": "merge", "x": 950, "y": 250, "config": {"label": "Results"}},
            {"id": "n9", "type": "output", "x": 1200, "y": 250, "config": {"label": "Translations"}},
        ],
        "edges": [
            {"from": "n1", "fromPort": "out", "to": "n2", "toPort": "input"},
            {"from": "n1", "fromPort": "out", "to": "n3", "toPort": "input"},
            {"from": "n1", "fromPort": "out", "to": "n4", "toPort": "input"},
            {"from": "n2", "fromPort": "out", "to": "n5", "toPort": "prompt"},
            {"from": "n3", "fromPort": "out", "to": "n6", "toPort": "prompt"},
            {"from": "n4", "fromPort": "out", "to": "n7", "toPort": "prompt"},
            {"from": "n5", "fromPort": "out", "to": "n8", "toPort": "in1"},
            {"from": "n6", "fromPort": "out", "to": "n8", "toPort": "in2"},
            {"from": "n7", "fromPort": "out", "to": "n8", "toPort": "in3"},
            {"from": "n8", "fromPort": "out", "to": "n9", "toPort": "in"},
        ],
    },
    {
        "id": "api-chain",
        "name": "API → LLM Chain",
        "description": "Fetch data from API, analyze with LLM",
        "nodes": [
            {"id": "n1", "type": "http-request", "x": 80, "y": 200, "config": {"label": "Fetch API", "method": "GET", "url": ""}},
            {"id": "n2", "type": "json-parser", "x": 380, "y": 200, "config": {"label": "Parse JSON", "path": ""}},
            {"id": "n3", "type": "prompt-template", "x": 650, "y": 200, "config": {"label": "Analyze", "template": "Analyze this data and provide insights:\n\n{{input}}"}},
            {"id": "n4", "type": "llm-claude", "x": 950, "y": 200, "config": {"label": "Claude", "model": "claude-sonnet-4-20250514"}},
            {"id": "n5", "type": "output", "x": 1250, "y": 200, "config": {"label": "Analysis"}},
        ],
        "edges": [
            {"from": "n1", "fromPort": "out", "to": "n2", "toPort": "in"},
            {"from": "n2", "fromPort": "out", "to": "n3", "toPort": "input"},
            {"from": "n3", "fromPort": "out", "to": "n4", "toPort": "prompt"},
            {"from": "n4", "fromPort": "out", "to": "n5", "toPort": "in"},
        ],
    },
]


# ─── Workflow Engine ───

async def run_workflow(nodes: list, edges: list, settings: dict) -> dict:
    """Execute workflow by topological sort and sequential execution."""
    node_map = {n["id"]: n for n in nodes}
    results = {}

    # Build adjacency & in-degree
    adj: dict[str, list] = {n["id"]: [] for n in nodes}
    in_deg = {n["id"]: 0 for n in nodes}
    edge_map: dict[str, dict[str, str]] = {}  # to_id -> {toPort: from_id:fromPort}

    for e in edges:
        adj[e["from"]].append(e["to"])
        in_deg[e["to"]] = in_deg.get(e["to"], 0) + 1
        edge_map.setdefault(e["to"], {})[e.get("toPort", "in")] = f'{e["from"]}:{e.get("fromPort", "out")}'

    # Topological sort (Kahn's)
    queue = [nid for nid, deg in in_deg.items() if deg == 0]
    order = []
    while queue:
        nid = queue.pop(0)
        order.append(nid)
        for neighbor in adj[nid]:
            in_deg[neighbor] -= 1
            if in_deg[neighbor] == 0:
                queue.append(neighbor)

    # Execute in order
    for nid in order:
        node = node_map[nid]
        inputs = {}
        for port, source in edge_map.get(nid, {}).items():
            src_id, src_port = source.split(":")
            inputs[port] = results.get(src_id, {}).get(src_port, "")

        result = await execute_node(
            node["type"],
            node.get("config", {}),
            inputs,
            settings,
        )
        results[nid] = result

    return results


async def execute_node(node_type: str, config: dict, inputs: dict, settings: dict) -> dict:
    """Execute a single node and return outputs."""

    if node_type == "text-input":
        return {"out": config.get("value", "")}

    elif node_type == "prompt-template":
        template = config.get("template", "{{input}}")
        text = template
        # Replace {{variable}} with inputs
        for key, val in inputs.items():
            text = text.replace(f"{{{{{key}}}}}", str(val))
        # Also replace generic {{input}} with first input
        if inputs:
            first_val = next(iter(inputs.values()))
            text = text.replace("{{input}}", str(first_val))
        return {"out": text}

    elif node_type == "llm-openai":
        api_key = settings.get("openai_api_key", os.environ.get("OPENAI_API_KEY", ""))
        if not api_key:
            return {"out": "[Error: OpenAI API key not set]"}
        model = config.get("model", "gpt-4o-mini")
        prompt = inputs.get("prompt", inputs.get("in", ""))
        system = config.get("system", "You are a helpful assistant.")

        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": model,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": prompt},
                    ],
                    "max_tokens": int(config.get("max_tokens", 2048)),
                    "temperature": float(config.get("temperature", 0.7)),
                },
            )
            data = resp.json()
            if "error" in data:
                return {"out": f"[OpenAI Error: {data['error'].get('message', str(data['error']))}]"}
            return {"out": data["choices"][0]["message"]["content"]}

    elif node_type == "llm-claude":
        api_key = settings.get("anthropic_api_key", os.environ.get("ANTHROPIC_API_KEY", ""))
        if not api_key:
            return {"out": "[Error: Anthropic API key not set]"}
        model = config.get("model", "claude-sonnet-4-20250514")
        prompt = inputs.get("prompt", inputs.get("in", ""))
        system = config.get("system", "You are a helpful assistant.")

        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={
                    "model": model,
                    "max_tokens": int(config.get("max_tokens", 2048)),
                    "system": system,
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
            data = resp.json()
            if "error" in data:
                return {"out": f"[Claude Error: {data['error'].get('message', str(data['error']))}]"}
            return {"out": data["content"][0]["text"]}

    elif node_type == "llm-ollama":
        base_url = config.get("base_url", "http://localhost:11434")
        model = config.get("model", "llama3")
        prompt = inputs.get("prompt", inputs.get("in", ""))

        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(
                f"{base_url}/api/generate",
                json={"model": model, "prompt": prompt, "stream": False},
            )
            data = resp.json()
            return {"out": data.get("response", str(data))}

    elif node_type == "http-request":
        method = config.get("method", "GET").upper()
        url = config.get("url", "")
        headers = config.get("headers", {})
        body = inputs.get("body", config.get("body", ""))

        if not url:
            return {"out": "[Error: URL not set]"}

        async with httpx.AsyncClient(timeout=30) as client:
            kwargs = {"headers": headers}
            if method in ("POST", "PUT", "PATCH") and body:
                kwargs["content"] = body
            resp = await client.request(method, url, **kwargs)
            return {"out": resp.text, "status": resp.status_code}

    elif node_type == "json-parser":
        raw = inputs.get("in", inputs.get("input", ""))
        path = config.get("path", "")
        try:
            data = json.loads(raw) if isinstance(raw, str) else raw
            if path:
                for key in path.split("."):
                    if key.isdigit():
                        data = data[int(key)]
                    else:
                        data = data[key]
            return {"out": json.dumps(data) if not isinstance(data, str) else data}
        except Exception as e:
            return {"out": f"[JSON Parse Error: {e}]"}

    elif node_type == "text-split":
        text = inputs.get("in", inputs.get("input", ""))
        delimiter = config.get("delimiter", "\n")
        parts = str(text).split(delimiter)
        return {"out": json.dumps(parts), "count": len(parts)}

    elif node_type == "regex":
        text = inputs.get("in", inputs.get("input", ""))
        pattern = config.get("pattern", "")
        try:
            matches = re.findall(pattern, str(text))
            return {"out": json.dumps(matches), "count": len(matches)}
        except re.error as e:
            return {"out": f"[Regex Error: {e}]"}

    elif node_type == "template":
        tpl = config.get("template", "")
        for key, val in inputs.items():
            tpl = tpl.replace(f"{{{{{key}}}}}", str(val))
        return {"out": tpl}

    elif node_type == "merge":
        parts = []
        for key in sorted(inputs.keys()):
            parts.append(str(inputs[key]))
        separator = config.get("separator", "\n---\n")
        return {"out": separator.join(parts)}

    elif node_type == "if-else":
        condition = config.get("condition", "")
        value = inputs.get("in", inputs.get("input", ""))
        # Simple condition evaluation
        result = bool(value and str(value).strip())
        if condition == "empty":
            result = not bool(str(value).strip())
        elif condition == "contains" and config.get("value"):
            result = config["value"] in str(value)
        return {"true": value if result else "", "false": "" if result else value}

    elif node_type == "javascript":
        # Note: for security, JS execution should happen client-side
        return {"out": inputs.get("in", "")}

    elif node_type == "output":
        value = inputs.get("in", inputs.get("input", ""))
        return {"out": value, "display": str(value)}

    elif node_type == "logger":
        value = inputs.get("in", inputs.get("input", ""))
        return {"out": value}

    elif node_type == "delay":
        ms = int(config.get("ms", 1000))
        await asyncio.sleep(min(ms, 10000) / 1000.0)
        return {"out": inputs.get("in", "")}

    return {"out": ""}


# ─── WebSocket: Live Execution ───

@app.websocket("/ws/execute")
async def ws_execute(websocket: WebSocket):
    await websocket.accept()
    try:
        while True:
            msg = await websocket.receive_text()
            data = json.loads(msg)

            if data.get("type") == "execute":
                nodes = data.get("nodes", [])
                edges = data.get("edges", [])
                settings = data.get("settings", {})

                node_map = {n["id"]: n for n in nodes}

                # Build execution order
                adj: dict[str, list] = {n["id"]: [] for n in nodes}
                in_deg = {n["id"]: 0 for n in nodes}
                edge_map: dict[str, dict] = {}

                for e in edges:
                    adj[e["from"]].append(e["to"])
                    in_deg[e["to"]] = in_deg.get(e["to"], 0) + 1
                    edge_map.setdefault(e["to"], {})[e.get("toPort", "in")] = f'{e["from"]}:{e.get("fromPort", "out")}'

                queue = [nid for nid, deg in in_deg.items() if deg == 0]
                order = []
                while queue:
                    nid = queue.pop(0)
                    order.append(nid)
                    for nb in adj[nid]:
                        in_deg[nb] -= 1
                        if in_deg[nb] == 0:
                            queue.append(nb)

                results = {}
                for nid in order:
                    node = node_map[nid]
                    inputs = {}
                    for port, source in edge_map.get(nid, {}).items():
                        src_id, src_port = source.split(":")
                        inputs[port] = results.get(src_id, {}).get(src_port, "")

                    # Notify: executing
                    await websocket.send_text(json.dumps({
                        "type": "node-start",
                        "nodeId": nid,
                    }))

                    try:
                        result = await execute_node(
                            node["type"],
                            node.get("config", {}),
                            inputs,
                            settings,
                        )
                        results[nid] = result

                        await websocket.send_text(json.dumps({
                            "type": "node-done",
                            "nodeId": nid,
                            "result": result,
                        }))
                    except Exception as e:
                        await websocket.send_text(json.dumps({
                            "type": "node-error",
                            "nodeId": nid,
                            "error": str(e),
                        }))

                await websocket.send_text(json.dumps({
                    "type": "workflow-done",
                    "results": results,
                }))

    except WebSocketDisconnect:
        pass


# ─── CLI ───

def main():
    """Launch FlowPipe server."""
    @click.command()
    @click.option("--host", "-h", default="0.0.0.0", help="Bind address")
    @click.option("--port", "-p", default=5050, help="Port number")
    @click.option("--reload", "-r", is_flag=True, help="Auto-reload on changes")
    @click.version_option(__version__, prog_name="flowpipe")
    def run(host: str, port: int, reload: bool):
        """FlowPipe — Visual AI Workflow Builder."""
        print(f"""
  \033[38;5;214m╔══════════════════════════════════════════════════╗
  ║                                                  ║
  ║   \033[1;38;5;220m⚡ FlowPipe\033[0;38;5;214m v{__version__:<34s}║
  ║   \033[38;5;252mVisual AI Workflow Builder\033[38;5;214m                    ║
  ║                                                  ║
  ║   \033[1;38;5;252mOpen:\033[0;38;5;214m  http://{(host if host != '0.0.0.0' else 'localhost')}:{port:<23d}║
  ║                                                  ║
  ╚══════════════════════════════════════════════════╝\033[0m
        """)
        uvicorn.run(
            "flowpipe.app:app",
            host=host,
            port=port,
            reload=reload,
            log_level="info",
        )

    run()


if __name__ == "__main__":
    main()
