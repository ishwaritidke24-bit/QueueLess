# QueueLess

Real-time queue management platform for clinics, diagnostic centres, and appointment-based service businesses.

## Project Structure

- `client/` – Frontend application (not yet implemented)
- `server/` – Node.js + Express 5 + Socket.IO + MongoDB backend

## Backend Setup

1. Navigate to the server directory:
   ```bash
   cd server
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and set `MONGODB_URI`, `JWT_SECRET`, and other environment variables.
4. Start the development server:
   ```bash
   npm run dev
   ```
   Or start in production mode:
   ```bash
   npm start
   ```
5. Run automated tests:
   ```bash
   npm test
   ```
