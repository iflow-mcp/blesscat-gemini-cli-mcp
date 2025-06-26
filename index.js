#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { spawn } from 'child_process';
import { promisify } from 'util';

const server = new Server(
  {
    name: 'gemini-mcp',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

async function executeGeminiCommand(args) {
  return new Promise((resolve, reject) => {
    const gemini = spawn('gemini', args, {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    gemini.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    gemini.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    gemini.on('close', (code) => {
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(new Error(`Gemini CLI exited with code ${code}: ${stderr}`));
      }
    });

    gemini.on('error', (error) => {
      reject(new Error(`Failed to start Gemini CLI: ${error.message}`));
    });
  });
}

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'gemini_chat',
        description: 'Send a message to Gemini and get a response',
        inputSchema: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              description: 'The message to send to Gemini',
            },
            model: {
              type: 'string',
              description: 'The Gemini model to use (optional)',
              default: 'gemini-pro',
            },
          },
          required: ['message'],
        },
      },
      {
        name: 'gemini_generate',
        description: 'Generate content with Gemini using a specific prompt',
        inputSchema: {
          type: 'object',
          properties: {
            prompt: {
              type: 'string',
              description: 'The prompt for content generation',
            },
            model: {
              type: 'string',
              description: 'The Gemini model to use (optional)',
              default: 'gemini-pro',
            },
            temperature: {
              type: 'number',
              description: 'Temperature for generation (0.0-1.0)',
              minimum: 0,
              maximum: 1,
            },
          },
          required: ['prompt'],
        },
      },
      {
        name: 'gemini_list_models',
        description: 'List available Gemini models',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'gemini_chat': {
        const { message, model = 'gemini-pro' } = args;
        const geminiArgs = ['chat', '-m', model, message];
        const result = await executeGeminiCommand(geminiArgs);
        
        return {
          content: [
            {
              type: 'text',
              text: result,
            },
          ],
        };
      }

      case 'gemini_generate': {
        const { prompt, model = 'gemini-pro', temperature } = args;
        const geminiArgs = ['generate', '-m', model];
        
        if (temperature !== undefined) {
          geminiArgs.push('-t', temperature.toString());
        }
        
        geminiArgs.push(prompt);
        const result = await executeGeminiCommand(geminiArgs);
        
        return {
          content: [
            {
              type: 'text',
              text: result,
            },
          ],
        };
      }

      case 'gemini_list_models': {
        const result = await executeGeminiCommand(['models', 'list']);
        
        return {
          content: [
            {
              type: 'text',
              text: result,
            },
          ],
        };
      }

      default:
        throw new McpError(
          ErrorCode.MethodNotFound,
          `Unknown tool: ${name}`
        );
    }
  } catch (error) {
    throw new McpError(
      ErrorCode.InternalError,
      `Tool execution failed: ${error.message}`
    );
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Gemini MCP server running on stdio');
}

main().catch((error) => {
  console.error('Server failed to start:', error);
  process.exit(1);
});