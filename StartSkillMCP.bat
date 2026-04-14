@echo off
echo Starting Skill MCP Server on port 3002...
cd /d "%~dp0"
node build/index.js --port=3002 --transport=stream
