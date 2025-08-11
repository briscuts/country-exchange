// server.js

const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs/promises');
const { Server } = require('socket.io');
const bcrypt = require('bcrypt'); // For password hashing (optional but recommended)

const PORT = process.env.PORT || 3000;
const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Paths to your JSON data files
const USERS_FILE = path.join(__dirname, 'data', 'users.json');
const OFFERS_FILE = path.join(__dirname, 'data', 'offers.json');

// Middleware
app.use(express.json()); // Parse JSON request bodies
app.use(express.static(path.join(__dirname))); // Serve static files (index.html, script.js, etc.)

// Helper: Read JSON file safely
async function readJSON(file) {
  try {
    const data = await fs.readFile(file, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error(`Error reading ${file}:`, err);
    return [];
  }
}

// Helper: Write JSON file safely
async function writeJSON(file, data) {
  try {
    await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error(`Error writing ${file}:`, err);
  }
}

// Simple token system (in production use JWT or similar)
const tokens = new Map(); // token => username

// Generate a simple random token (NOT cryptographically secure; replace with JWT in production)
function generateToken() {
  return Math.random().toString(36).substr(2);
}

// Middleware to authenticate user by token Authorization header
async function authenticate(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }
  const token = authHeader.substring(7);
  const username = tokens.get(token);
  if (!username) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // Attach user info to req
  const users = await readJSON(USERS_FILE);
  const user = users.find(u => u.username === username);
  if (!user) {
    return res.status(401).json({ error: 'User not found' });
  }
  req.user = user;
  next();
}

// ----------- Routes ------------

// Health check
app.get('/status', (req, res) => {
  res.json({ status: 'OK', timestamp: Date.now() });
});

// Login endpoint
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  const users = await readJSON(USERS_FILE);

  // Find user case-insensitive
  const user = users.find(u => u.username.toLowerCase() === username.toLowerCase());
  if (!user) return res.status(401).json({ error: 'Invalid username or password' });

  // Assume passwords are stored hashed; if not, handle accordingly
  const passwordMatches = await bcrypt.compare(password, user.passwordHash || '');
  if (!passwordMatches) return res.status(401).json({ error: 'Invalid username or password' });

  // Generate token, store it temporarily in memory
  const token = generateToken();
  tokens.set(token, user.username);

  res.json({ token, username: user.username, country: user.country });
});

// Get all offers for a country
app.get('/api/offers', async (req, res) => {
  const country = req.query.country;
  if (!country) return res.status(400).json({ error: 'Country query parameter is required' });

  const offers = await readJSON(OFFERS_FILE);
  const filtered = offers.filter(o => o.country === country.toLowerCase());
  res.json(filtered);
});

// Add a new offer (authenticated, user can only add for their own country)
app.post('/api/offers', authenticate, async (req, res) => {
  const user = req.user;
  const { resource, amount, wantResource, wantAmount, country } = req.body;

  if (!resource || !amount || !wantResource || !wantAmount || !country) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  if (country.toLowerCase() !== user.country.toLowerCase()) {
    return res.status(403).json({ error: 'You can add offers only for your own country' });
  }

  const offers = await readJSON(OFFERS_FILE);

  // Create new offer with a unique ID
  const newOffer = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
    resource,
    amount,
    wantResource,
    wantAmount,
    country: country.toLowerCase(),
    undeletable: false
  };

  offers.push(newOffer);
  await writeJSON(OFFERS_FILE, offers);

  // Notify all clients
  io.emit('offer-updated', { country: newOffer.country });

  res.status(201).json(newOffer);
});

// Delete an offer by ID (authenticated, allow only if belongs to user country and not undeletable)
app.delete('/api/offers/:id', authenticate, async (req, res) => {
  const user = req.user;
  const offerId = req.params.id;

  let offers = await readJSON(OFFERS_FILE);
  const offerIndex = offers.findIndex(o => o.id === offerId);

  if (offerIndex === -1) {
    return res.status(404).json({ error: 'Offer not found' });
  }

  const offer = offers[offerIndex];

  if (offer.country.toLowerCase() !== user.country.toLowerCase()) {
    return res.status(403).json({ error: 'You can delete offers only in your own country' });
  }

  if (offer.undeletable) {
    return res.status(403).json({ error: 'This offer is protected and cannot be deleted' });
  }

  offers.splice(offerIndex, 1);
  await writeJSON(OFFERS_FILE, offers);

  io.emit('offer-updated', { country: offer.country });

  res.json({ message: 'Offer deleted' });
});

// ----------- Socket.IO --------------------------------

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// ----------- Start server -------------

server.listen(3000, '0.0.0.0', () => {
  console.log('Server running on port 3000');
});

