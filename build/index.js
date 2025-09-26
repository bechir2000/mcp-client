import { BedrockRuntimeClient, InvokeModelCommand } from "@aws-sdk/client-bedrock-runtime";
import { copyURL } from './encode.js';
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import readline from "readline/promises";
import dotenv from "dotenv";
import fs from "fs";
dotenv.config();
const prompt = fs.readFileSync("prompt.txt", "utf-8");
class MCPClient {
    mcp;
    bedrock;
    transport = null;
    tools = [];
    messages = [];
    constructor() {
        this.bedrock = new BedrockRuntimeClient({
            region: "us-west-2"
        });
        this.mcp = new Client({ name: "mcp-client-cli", version: "1.0.0" });
        this.messages = [];
    }
    async connectToServer() {
        try {
            this.transport = new StreamableHTTPClientTransport(new URL("http://localhost:4000/mcp"));
            this.mcp.connect(this.transport);
            const toolsResult = await this.mcp.listTools();
            this.tools = toolsResult.tools.map((tool) => {
                return {
                    name: tool.name,
                    description: tool.description,
                    input_schema: tool.inputSchema,
                };
            });
            console.log("Connected to server with tools:", this.tools.map(({ name }) => name));
        }
        catch (e) {
            console.log("Failed to connect to MCP server: ", e);
            throw e;
        }
    }
    async processQuery(query) {
        /*const messages: MessageParam[] = [
          {
            role: "user",
            content: query,
          },
        ];*/
        this.messages.push({
            role: "user",
            content: query,
        });
        const params = {
            modelId: "anthropic.claude-3-5-sonnet-20241022-v2:0",
            body: JSON.stringify({
                anthropic_version: "bedrock-2023-05-31",
                max_tokens: 200000,
                messages: this.messages,
                tools: this.tools,
            }),
            contentType: "application/json",
        };
        const command = new InvokeModelCommand(params);
        var response = null;
        //send to llm
        try {
            response = await this.bedrock.send(command);
        }
        catch (error) {
            console.log(error);
            throw error;
        }
        // LLM returns with tool we use and params
        const responseBody = JSON.parse(new TextDecoder().decode(response.body));
        const content = responseBody.content;
        console.log(content);
        const finalText = [];
        const toolResults = [];
        for (const item of content) {
            if (item.type === "text") {
                finalText.push(item.text);
                this.messages.push({
                    role: "assistant",
                    content: item.text,
                });
            }
            else if (item.type === "tool_use") {
                const toolName = item.name;
                const toolArgs = item.input;
                const result = await this.mcp.callTool({
                    name: toolName,
                    arguments: toolArgs,
                });
                //console.log(result)
                toolResults.push(result);
                finalText.push(`[Calling tool ${toolName} with args ${JSON.stringify(toolArgs)}]`);
                this.messages.push({
                    role: "user",
                    content: result.content,
                });
                const params = {
                    modelId: "anthropic.claude-3-5-sonnet-20241022-v2:0",
                    body: JSON.stringify({
                        anthropic_version: "bedrock-2023-05-31",
                        max_tokens: 200000,
                        system: prompt,
                        messages: this.messages,
                    }),
                    contentType: "application/json",
                };
                const command = new InvokeModelCommand(params);
                const followUpResponse = await this.bedrock.send(command);
                const followUpBody = JSON.parse(new TextDecoder().decode(followUpResponse.body));
                const followUpContent = followUpBody.content;
                if (followUpContent[0].type === "text") {
                    finalText.push(followUpContent[0].text);
                    this.messages.push({
                        role: "assistant",
                        content: followUpContent[0].text,
                    });
                }
            }
        }
        const res = finalText.join("\n");
        // Try to match a code block labeled tsx or jsx
        const codeMatch = res.match(/```(tsx|jsx)\s*([\s\S]*?)```/);
        if (codeMatch) {
            const codeBlock = codeMatch[0];
            const code = codeMatch[2].trim();
            const copyUrlResult = copyURL(code);
            // Return the code block, then the result of copyURL, then the rest of the response
            return `${codeBlock}\n\n${copyUrlResult}`;
        }
        return res;
    }
    async chatLoop() {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });
        try {
            console.log("\nMCP Client Started!");
            console.log("Type your queries or 'quit' to exit.");
            while (true) {
                const message = await rl.question("\nQuery: ");
                if (message.toLowerCase() === "quit") {
                    break;
                }
                const response = await this.processQuery(message);
                console.log("\n" + response);
            }
        }
        finally {
            rl.close();
        }
    }
    async cleanup() {
        await this.mcp.close();
    }
}
async function main() {
    const mcpClient = new MCPClient();
    try {
        await mcpClient.connectToServer();
        await mcpClient.chatLoop();
    }
    finally {
        await mcpClient.cleanup();
        process.exit(0);
    }
}
main();
