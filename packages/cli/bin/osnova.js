#!/usr/bin/env node
import { runCli } from '../dist/index.js'

runCli(process.argv.slice(2)).then((code) => {
  if (code !== 0) {
    process.exitCode = code
  }
}).catch((err) => {
  console.error(err)
  process.exitCode = 1
})
