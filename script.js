// Base backend API URL (adjust if backend is remote)
const API_BASE = '';

// Current auth token and logged-in user info
let token = localStorage.getItem('authToken') || null;
let loggedInUser = null; // { username, country }
let currentTab = 'marquet';

// DOM elements references...
const loginForm = document.getElementById('login');
const logoutBtn = document.getElementById('logoutBtn');
const offerForm = document.getElementById('offerForm');
const tabsDiv = document.getElementById('tabs');
const title = document.getElementById('countryTitle');
const tbody = document.querySelector('#exchangeTable tbody');
const loggedInUserSpan = document.getElementById('loggedInUser');

// Initialize Socket.IO client
const socket = io();

// Listen for server push updates
socket.on('offer-updated', data => {
  if (data.country === currentTab) {
    loadOffers(currentTab);
  }
});

// Helper: build headers with token if available
function getHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
  }
  return headers;
}

// Update UI based on login and tab state
function updateUI() {
  if (loggedInUser) {
    loginForm.style.display = 'none';
    logoutBtn.parentElement.style.display = 'block';
    offerForm.style.display = currentTab === loggedInUser.country ? 'block' : 'none';
    loggedInUserSpan.textContent = `${loggedInUser.username} (${loggedInUser.country})`;
  } else {
    loginForm.style.display = 'block';
    logoutBtn.parentElement.style.display = 'none';
    offerForm.style.display = 'none';
    loggedInUserSpan.textContent = '';
  }
  // Update active tab styling
  [...tabsDiv.children].forEach(tab => {
    tab.classList.toggle('active', tab.getAttribute('data-country') === currentTab);
  });
  title.textContent = `Exchange Offers: ${currentTab.charAt(0).toUpperCase() + currentTab.slice(1)}`;
}

// Load offers for a country and render in table
async function loadOffers(country) {
  tbody.innerHTML = '';
  try {
    const res = await fetch(`${API_BASE}/api/offers?country=${country}`);
    if (!res.ok) throw new Error('Failed to load offers');
    const offers = await res.json();

    if (!offers.length) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; font-style: italic; color:#bbb;">No offers available</td></tr>`;
      return;
    }

    offers.forEach(offer => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="resource-icon">${offer.resource || ''}</td>
        <td class="value">${offer.amount || ''}</td>
        <td>${offer.wantResource || ''}</td>
        <td>${offer.wantAmount || ''}</td>
        <td></td>
      `;
      const tdActions = tr.querySelector('td:last-child');

      // Show delete button only if logged in as owning country and not protected
      if (loggedInUser && loggedInUser.country === country && !offer.undeletable) {
        const btn = document.createElement('button');
        btn.textContent = 'Delete';
        btn.className = 'delete-btn';
        btn.title = 'Delete this offer';
        btn.onclick = async () => {
          if (confirm(`Delete offer:\nSell "${offer.resource}" (${offer.amount}) for "${offer.wantResource}" (${offer.wantAmount})?`)) {
            try {
              const delRes = await fetch(`${API_BASE}/api/offers/${offer.id}`, {
                method: 'DELETE',
                headers: getHeaders()
              });
              if (!delRes.ok) {
                const err = await delRes.json();
                alert(`Error deleting offer: ${err.error || delRes.statusText}`);
              }
              // Table reload will also be triggered by real-time socket event
            } catch {
              alert('Network error deleting offer');
            }
          }
        };
        tdActions.appendChild(btn);
      } else if (offer.undeletable) {
        tdActions.textContent = 'Protected';
        tdActions.classList.add('protected');
      }

      tbody.appendChild(tr);
    });
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" style="color:red; text-align:center;">Error loading offers</td></tr>`;
  }
}

// Activate a tab to load offers
function activateTab(country) {
  currentTab = country;
  updateUI();
  loadOffers(country);
}

// Login user handling
loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const username = e.target.username.value.trim().toLowerCase();
  const password = e.target.password.value;

  if (!username || !password) {
    alert('Please enter both username and password.');
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Login failed');
    }
    const data = await res.json();
    token = data.token;
    loggedInUser = { username: data.username, country: data.country };
    localStorage.setItem('authToken', token);
    updateUI();
    if (currentTab !== loggedInUser.country) {
      activateTab(loggedInUser.country);
    } else {
      loadOffers(currentTab);
    }
    offerForm.style.display = 'block';
    e.target.reset();
  } catch (err) {
    alert(`Login error: ${err.message}`);
  }
});

logoutBtn.addEventListener('click', () => {
  token = null;
  loggedInUser = null;
  localStorage.removeItem('authToken');
  updateUI();
  loadOffers(currentTab);
  offerForm.style.display = 'none';
});

// Add new offer handling
offerForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (!loggedInUser) {
    alert('You must be logged in to add offers.');
    return;
  }
  if (currentTab !== loggedInUser.country) {
    alert('You can only add offers to your own country.');
    return;
  }

  const resource = document.getElementById('resourceInput').value.trim();
  const amount = parseInt(document.getElementById('amountInput').value, 10);
  const wantResource = document.getElementById('wantResourceInput').value.trim();
  const wantAmount = parseInt(document.getElementById('wantAmountInput').value, 10);

  if (!resource || !amount || !wantResource || !wantAmount) {
    alert('Please fill in all fields correctly.');
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/offers`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ resource, amount, wantResource, wantAmount, country: loggedInUser.country }),
    });
    if (!res.ok) {
      const err = await res.json();
      alert('Error adding offer: ' + (err.error || res.statusText));
      return;
    }
    offerForm.reset();
    document.getElementById('resourceInput').focus();
    // Table reload will be triggered by real-time socket event
  } catch {
    alert('Network error adding offer.');
  }
});

// Tab click handler
tabsDiv.addEventListener('click', e => {
  if (!e.target.classList.contains('tab')) return;
  const country = e.target.getAttribute('data-country');
  activateTab(country);
});

// Initialize on page load
function init() {
  if (token) {
    // For demo: accept token but user info must be set via login
    // (Optionally, implement /me route to validate token & get user info)
  }
  updateUI();
  activateTab(currentTab);
}

init();
