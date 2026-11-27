#!/usr/bin/env node
/**
 * The remote MCP server of Quant-UX (Streamable HTTP + OAuth), see
 * src/http.js for the configuration. A .env file in the working directory
 * is read first; real environment variables win over it.
 */
import dotenv from 'dotenv'
import { startHttpServer } from '../src/http.js'

dotenv.config({ quiet: true })

startHttpServer()
