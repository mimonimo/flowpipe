# FlowPipe

**Visual AI Workflow Builder** — a drag-and-drop node editor for building LLM chains, API pipelines, and data workflows in your browser. No code required.

![Python](https://img.shields.io/badge/Python-3.10+-blue?logo=python)
![License](https://img.shields.io/badge/License-MIT-green)
![FastAPI](https://img.shields.io/badge/FastAPI-modern-009688?logo=fastapi)

## What is FlowPipe?

FlowPipe lets you visually connect **nodes** to build AI workflows:

```
[Prompt Template] → [Claude API] → [JSON Parser] → [Output]
                         ↓
                    [Logger Node]
```

Think of it as **Node-RED meets LangChain** — but simpler, faster, and entirely in the browser.

## Features

- **Visual Node Editor** — Drag-and-drop canvas with real-time wire connections
- **20+ Built-in Nodes** — LLM calls, HTTP requests, text transforms, conditionals, loops
- **AI Provider Support** — OpenAI, Anthropic (Claude), Google Gemini, Ollama (local)
- **Live Execution** — Run workflows step-by-step with real-time output preview
- **Templates** — Pre-built workflows for common tasks (summarize, translate, RAG, etc.)
- **Import/Export** — Save workflows as JSON, share with others
- **Zero Dependencies** — Pure vanilla JS frontend, no npm/node required
- **Dark Theme** — Beautiful editor designed for long sessions

## Quick Start

```bash
pip install flowpipe
flowpipe
```

Open http://localhost:5050 — start dragging nodes onto the canvas.

### Options

```bash
flowpipe --port 5050          # Custom port
flowpipe --host 0.0.0.0      # Bind to all interfaces
```

## Node Types

### Input/Output
| Node | Description |
|------|-------------|
| **Text Input** | Manual text entry or variable |
| **File Input** | Read from local file |
| **Output** | Display final result |
| **Logger** | Log intermediate values |

### AI / LLM
| Node | Description |
|------|-------------|
| **OpenAI** | GPT-4o, GPT-4o-mini calls |
| **Claude** | Claude Sonnet, Opus, Haiku |
| **Gemini** | Google Gemini Pro |
| **Ollama** | Local LLM (Llama, Mistral, etc.) |
| **Prompt Template** | Build prompts with {{variables}} |

### Transform
| Node | Description |
|------|-------------|
| **JSON Parser** | Extract fields from JSON |
| **Text Split** | Split text by delimiter or chunk size |
| **Regex** | Pattern matching and extraction |
| **Template** | String interpolation |
| **Merge** | Combine multiple inputs |

### Logic
| Node | Description |
|------|-------------|
| **If/Else** | Conditional branching |
| **Loop** | Iterate over arrays |
| **Switch** | Multi-way branching |
| **Delay** | Add pause between steps |

### Integration
| Node | Description |
|------|-------------|
| **HTTP Request** | GET/POST/PUT/DELETE to any API |
| **Webhook** | Receive external triggers |
| **JavaScript** | Custom JS code execution |

## Architecture

```
Browser (Canvas + Nodes)  ←→  FastAPI Backend  ←→  External APIs
   Pure JS / SVG wires         (uvicorn)          (OpenAI, Claude, etc.)
```

- **Frontend**: Vanilla JS canvas with SVG connection wires
- **Backend**: FastAPI for workflow execution and API proxying
- **Storage**: Local JSON files for saved workflows

## Development

```bash
git clone https://github.com/mimonimo/flowpipe.git
cd flowpipe
pip install -e .
flowpipe --reload
```

## License

MIT License. See [LICENSE](LICENSE).
