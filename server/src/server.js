import 'dotenv/config';
import http from 'node:http';
import { Server } from 'socket.io';
import app from './app.js';
import { connectDatabase } from './config/database.js';

function validateConfig() {
  const required = ['MONGODB_URI', 'JWT_SECRET'];
  const missing = required.filter((key) => !process.env[key]?.trim());

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`
    );
  }
}

async function startServer() {
  try {
    validateConfig();
    await connectDatabase();

    const port = Number(process.env.PORT) || 5000;
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';

    const httpServer = http.createServer(app);

    const io = new Server(httpServer, {
      cors: {
        origin: clientUrl,
        credentials: true,
      },
    });

    io.on('connection', (socket) => {
      console.log(`Socket connected: ${socket.id}`);

      socket.on('disconnect', (reason) => {
        console.log(`Socket disconnected: ${socket.id} (${reason})`);
      });
    });

    app.set('io', io);

    httpServer.listen(port, () => {
      console.log(
        `QueueLess server listening on port ${port} (${process.env.NODE_ENV || 'development'})`
      );
    });
  } catch (error) {
    console.error(`Failed to start server: ${error.message}`);
    process.exit(1);
  }
}

startServer();
