// SkillSwap Main Application JavaScript
document.addEventListener('DOMContentLoaded', () => {
    // Initialize the app
    initializeApp();
    
    // Setup global event listeners
    setupEventListeners();
});

// Global app state
let currentUser = null;
let socket = null;
let currentRequestId = null;

async function initializeApp() {
    try {
        // Check if user is logged in
        const response = await fetch('/api/user');
        
        if (response.ok) {
            const data = await response.json();
            currentUser = data.user;
            
            // Update UI with user data
            updateUserUI();
            
            // Load initial data
            await Promise.all([
                loadRequests(),
                loadStats(),
                loadOnlineUsers()
            ]);
            
            // Initialize Socket.IO
            initializeSocketIO();
            
            // Update connection status
            updateConnectionStatus();
            
            // Start auto-refresh
            startAutoRefresh();
            
        } else {
            // Not logged in, redirect to home
            if (!window.location.pathname.includes('/dashboard')) {
                window.location.href = '/';
            }
        }
    } catch (error) {
        console.error('Error initializing app:', error);
        
        // Show error notification
        showNotification('Failed to connect to server. Please refresh the page.', 'error');
        
        // Update connection status
        updateConnectionStatus();
    }
}

function updateUserUI() {
    if (!currentUser) return;
    
    // Update elements that exist on the page
    const elements = {
        'username': currentUser.username,
        'user-fullname': currentUser.username,
        'user-credits': currentUser.credits,
        'modal-credits': currentUser.credits,
        'user-helps': currentUser.helps_given,
        'user-rating': currentUser.rating,
        'current-user': currentUser.username,
        'user-location': currentUser.location || 'Set your location'
    };
    
    // Update text content
    Object.entries(elements).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = value;
        }
    });
    
    // Update avatar initials
    const initials = currentUser.username.split(' ').map(n => n[0]).join('').toUpperCase();
    const avatarElements = document.querySelectorAll('[id*="avatar"], .avatar-large, .user-avatar');
    avatarElements.forEach(element => {
        if (element.id.includes('avatar') || element.classList.contains('avatar-large') || element.classList.contains('user-avatar')) {
            element.textContent = initials;
        }
    });
    
    // Update skills list
    const skillsList = document.getElementById('skills-list');
    if (skillsList) {
        skillsList.innerHTML = '';
        if (currentUser.skills && currentUser.skills.length > 0) {
            currentUser.skills.forEach(skill => {
                const tag = document.createElement('span');
                tag.className = 'skill-tag';
                tag.textContent = skill;
                skillsList.appendChild(tag);
            });
        } else {
            skillsList.innerHTML = '<p style="color:#94a3b8;font-size:14px;">Add your skills in profile</p>';
        }
    }
}

async function loadRequests() {
    try {
        const response = await fetch('/api/requests');
        const container = document.getElementById('requests-container');
        const emptyState = document.getElementById('empty-state');
        
        if (!container || !emptyState) return;
        
        if (response.ok) {
            const data = await response.json();
            
            if (data.requests.length === 0) {
                container.style.display = 'none';
                emptyState.style.display = 'block';
            } else {
                container.style.display = 'block';
                emptyState.style.display = 'none';
                container.innerHTML = '';
                
                // Add requests
                data.requests.forEach(request => {
                    const isCreator = request.is_creator;
                    const alreadyOffered = request.already_offered;
                    const canOfferHelp = !isCreator && !alreadyOffered;
                    
                    const requestElement = document.createElement('div');
                    requestElement.className = 'request-card card-hover';
                    
                    const statusBadge = request.status === 'offer_received' 
                        ? '<span class="status-badge status-offer_received">Help Offered</span>'
                        : request.status === 'open'
                        ? '<span class="status-badge status-open">Open</span>'
                        : '';
                    
                    requestElement.innerHTML = `
                        <div class="request-header">
                            <div class="request-title">${escapeHtml(request.title)}</div>
                            <div class="request-category">${escapeHtml(request.category)}</div>
                        </div>
                        <div class="request-description">${escapeHtml(request.description)}</div>
                        <div class="request-meta">
                            <span><i class="fas fa-user"></i> ${escapeHtml(request.created_by)}</span>
                            <span><i class="fas fa-clock"></i> ${formatDate(request.created_at)}</span>
                            ${statusBadge}
                        </div>
                        <div class="request-actions">
                            ${canOfferHelp ? `
                                <button class="btn btn-primary" onclick="openOfferHelp('${request.id}')">
                                    <i class="fas fa-handshake"></i> Offer Help
                                </button>
                            ` : isCreator ? `
                                <button class="btn btn-disabled" disabled>
                                    <i class="fas fa-user"></i> Your Request
                                </button>
                            ` : alreadyOffered ? `
                                <button class="btn btn-success" disabled>
                                    <i class="fas fa-check"></i> Help Offered
                                </button>
                            ` : ''}
                            <button class="btn btn-secondary" onclick="viewRequestDetails('${request.id}')">
                                <i class="fas fa-info-circle"></i> Details
                            </button>
                        </div>
                    `;
                    container.appendChild(requestElement);
                });
            }
        }
    } catch (error) {
        console.error('Error loading requests:', error);
    }
}

async function loadStats() {
    try {
        const response = await fetch('/api/stats');
        if (response.ok) {
            const stats = await response.json();
            
            const elements = {
                'total-members': stats.total_members,
                'skill-exchanges': stats.skill_exchanges,
                'active-today': stats.active_today
            };
            
            Object.entries(elements).forEach(([id, value]) => {
                const element = document.getElementById(id);
                if (element) {
                    element.textContent = value;
                }
            });
        }
    } catch (error) {
        console.error('Error loading stats:', error);
    }
}

async function loadOnlineUsers() {
    try {
        // Since we don't have a specific endpoint, we'll update the UI
        const onlineCount = document.getElementById('online-count');
        if (onlineCount) {
            // For now, show at least 1 (the current user)
            onlineCount.textContent = '1';
        }
    } catch (error) {
        console.error('Error loading online users:', error);
    }
}

function initializeSocketIO() {
    try {
        socket = io();
        
        socket.on('connect', () => {
            console.log('Connected to SkillSwap server');
            updateConnectionStatus();
            showNotification('Connected to community', 'info');
        });
        
        socket.on('new_request', (request) => {
            loadRequests();
            showNotification(`New request: ${request.title}`, 'info');
        });
        
        socket.on('offer_made', (data) => {
            showNotification(`Help offered for: ${data.request_title}`, 'info');
            loadRequests();
            loadStats();
        });
        
        socket.on('disconnect', () => {
            updateConnectionStatus();
            showNotification('Disconnected from server', 'error');
        });
        
        socket.on('connect_error', (error) => {
            console.error('Socket connection error:', error);
            updateConnectionStatus();
        });
        
    } catch (error) {
        console.error('Error initializing Socket.IO:', error);
    }
}

function updateConnectionStatus() {
    const statusEl = document.getElementById('connection-status');
    const iconEl = document.getElementById('connection-icon');
    
    if (!statusEl || !iconEl) return;
    
    if (socket && socket.connected) {
        statusEl.textContent = 'Connected';
        iconEl.className = 'fas fa-wifi connected';
        iconEl.style.color = '#4CAF50';
    } else {
        statusEl.textContent = 'Disconnected';
        iconEl.className = 'fas fa-wifi-slash disconnected';
        iconEl.style.color = '#f44336';
    }
}

function startAutoRefresh() {
    // Auto refresh every 30 seconds
    setInterval(() => {
        if (socket && socket.connected) {
            loadStats();
            loadRequests();
            updateConnectionStatus();
        }
    }, 30000);
}

// Modal Functions
function openCreateRequest() {
    const modal = document.getElementById('create-request-modal');
    if (modal) {
        modal.classList.add('active');
    }
}

function openOfferHelp(requestId) {
    currentRequestId = requestId;
    
    // Find request details
    fetch('/api/requests')
        .then(res => res.json())
        .then(data => {
            const request = data.requests.find(r => r.id === requestId);
            const detailsEl = document.getElementById('offer-request-details');
            
            if (request && detailsEl) {
                detailsEl.innerHTML = `
                    <h4>${escapeHtml(request.title)}</h4>
                    <p>${escapeHtml(request.description.substring(0, 150))}${request.description.length > 150 ? '...' : ''}</p>
                    <div class="meta">
                        <span><i class="fas fa-user"></i> ${escapeHtml(request.created_by)}</span>
                        <span><i class="fas fa-tag"></i> ${escapeHtml(request.category)}</span>
                    </div>
                `;
            }
        })
        .catch(error => {
            console.error('Error loading request details:', error);
        });
    
    const modal = document.getElementById('offer-help-modal');
    if (modal) {
        modal.classList.add('active');
    }
}

async function submitOfferHelp() {
    if (!currentRequestId) return;
    
    const messageInput = document.getElementById('offer-message');
    const message = messageInput ? messageInput.value : '';
    
    try {
        const response = await fetch(`/api/requests/${currentRequestId}/offer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message })
        });
        
        if (response.ok) {
            const data = await response.json();
            closeModal();
            showNotification('Help offered successfully!', 'success');
            loadRequests();
            
            // Refresh user data to update helps_given
            const userResponse = await fetch('/api/user');
            if (userResponse.ok) {
                const userData = await userResponse.json();
                currentUser = userData.user;
                updateUserUI();
            }
            
            // Clear form
            if (messageInput) {
                messageInput.value = '';
            }
        } else {
            const error = await response.json();
            showNotification(error.error || 'Failed to offer help', 'error');
        }
    } catch (error) {
        showNotification('Network error. Please try again.', 'error');
    }
}

async function createRequest() {
    const titleInput = document.getElementById('request-title');
    const descriptionInput = document.getElementById('request-description');
    const categorySelect = document.getElementById('request-category');
    
    if (!titleInput || !descriptionInput || !categorySelect) return;
    
    const title = titleInput.value.trim();
    const description = descriptionInput.value.trim();
    const category = categorySelect.value;
    
    if (!title || !description || !category) {
        showNotification('Please fill in all fields', 'error');
        return;
    }
    
    try {
        const response = await fetch('/api/requests', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, description, category })
        });
        
        if (response.ok) {
            const data = await response.json();
            closeModal();
            showNotification('Request created successfully!', 'success');
            
            // Refresh data
            await Promise.all([
                loadRequests(),
                loadStats()
            ]);
            
            // Refresh user data to update credits
            const userResponse = await fetch('/api/user');
            if (userResponse.ok) {
                const userData = await userResponse.json();
                currentUser = userData.user;
                updateUserUI();
            }
            
            // Clear form
            titleInput.value = '';
            descriptionInput.value = '';
            categorySelect.value = '';
            
        } else {
            const error = await response.json();
            showNotification(error.error || 'Failed to create request', 'error');
        }
    } catch (error) {
        showNotification('Network error. Please try again.', 'error');
    }
}

function closeModal() {
    const modals = document.querySelectorAll('.modal');
    modals.forEach(modal => {
        modal.classList.remove('active');
    });
    currentRequestId = null;
}

async function logout() {
    try {
        await fetch('/api/logout');
        window.location.href = '/';
    } catch (error) {
        console.error('Logout error:', error);
        showNotification('Logout failed', 'error');
    }
}

function browseCommunity() {
    showNotification('Community browsing feature coming soon!', 'info');
}

function viewRequestDetails(requestId) {
    showNotification('Request details feature coming soon!', 'info');
}

// Utility Functions
function showNotification(message, type = 'info') {
    // Remove existing notifications
    const existingNotifications = document.querySelectorAll('.notification');
    existingNotifications.forEach(n => n.remove());
    
    // Create notification
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    
    const icon = type === 'success' ? 'check-circle' :
                 type === 'error' ? 'exclamation-circle' :
                 'info-circle';
    
    notification.innerHTML = `
        <i class="fas fa-${icon}"></i>
        <span>${escapeHtml(message)}</span>
    `;
    
    document.body.appendChild(notification);
    
    // Auto remove after 5 seconds
    setTimeout(() => {
        notification.style.animation = 'slideOutRight 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 5000);
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatDate(dateString) {
    try {
        const date = new Date(dateString);
        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);
        
        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays < 7) return `${diffDays}d ago`;
        
        return date.toLocaleDateString();
    } catch (error) {
        return dateString;
    }
}

// Setup Event Listeners
function setupEventListeners() {
    // Create request form
    const createRequestForm = document.getElementById('create-request-form');
    if (createRequestForm) {
        createRequestForm.addEventListener('submit', (e) => {
            e.preventDefault();
            createRequest();
        });
    }
    
    // Offer help form
    const offerHelpForm = document.getElementById('offer-help-form');
    if (offerHelpForm) {
        offerHelpForm.addEventListener('submit', (e) => {
            e.preventDefault();
            submitOfferHelp();
        });
    }
    
    // Close modals when clicking outside
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeModal();
            }
        });
    });
    
    // Close modals with Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal();
        }
    });
    
    // Logout button
    const logoutBtn = document.querySelector('[onclick*="logout"]');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            logout();
        });
    }
}

// Make functions globally available
window.openCreateRequest = openCreateRequest;
window.openOfferHelp = openOfferHelp;
window.closeModal = closeModal;
window.loadRequests = loadRequests;
window.browseCommunity = browseCommunity;
window.viewRequestDetails = viewRequestDetails;
window.logout = logout;

// Initialize when DOM is loaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}