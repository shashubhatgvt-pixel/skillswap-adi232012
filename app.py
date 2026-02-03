from flask import Flask, jsonify, request, session, redirect, render_template
from flask_cors import CORS
from flask_socketio import SocketIO, emit
import json
import os
from datetime import datetime
import uuid

app = Flask(__name__, static_folder='static', static_url_path='', template_folder='templates')
app.secret_key = os.environ.get('SECRET_KEY', 'skillswap-secret-key-2024')
CORS(app)
socketio = SocketIO(app, cors_allowed_origins="*")

# Database
DB_FILE = 'data.json'

def init_database():
    if not os.path.exists(DB_FILE):
        default_data = {
            "users": [],
            "requests": [],
            "stats": {"total_members": 0, "skill_exchanges": 0, "active_today": 0}
        }
        save_database(default_data)

def load_database():
    try:
        with open(DB_FILE, 'r') as f:
            return json.load(f)
    except:
        init_database()
        return load_database()

def save_database(data):
    with open(DB_FILE, 'w') as f:
        json.dump(data, f, indent=2)

# ========== API ROUTES ==========

@app.route('/api/health')
def health():
    return jsonify({"status": "ok", "message": "SkillSwap API Running 🚀"})

@app.route('/api/register', methods=['POST'])
def register():
    data = request.json
    username = data.get('username', '').strip()
    email = data.get('email', '').strip()
    password = data.get('password', '')
    
    if not username or not email or not password:
        return jsonify({'error': 'All fields required'}), 400
    
    db = load_database()
    
    if any(u['email'] == email for u in db['users']):
        return jsonify({'error': 'Email exists'}), 400
    
    new_user = {
        'id': str(uuid.uuid4()),
        'username': username,
        'email': email,
        'password': password,
        'skills': data.get('skills', []),
        'rating': 5.0,
        'helps_given': 0,
        'credits': 10,
        'location': data.get('location', ''),
        'created_at': datetime.now().isoformat()
    }
    
    db['users'].append(new_user)
    db['stats']['total_members'] = len(db['users'])
    save_database(db)
    
    session['user_id'] = new_user['id']
    return jsonify({'success': True, 'user': new_user})

@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    email = data.get('email', '').strip()
    password = data.get('password', '')
    
    db = load_database()
    user = next((u for u in db['users'] if u['email'] == email and u['password'] == password), None)
    
    if not user:
        return jsonify({'error': 'Invalid credentials'}), 401
    
    session['user_id'] = user['id']
    return jsonify({'success': True, 'user': user})

@app.route('/api/logout')
def logout():
    session.clear()
    return jsonify({'success': True})

@app.route('/api/requests', methods=['GET'])
def get_requests():
    db = load_database()
    user_id = session.get('user_id')
    
    # Add user info to each request
    requests = db['requests'][-10:]  # Get last 10 requests
    for req in requests:
        # Find creator
        creator = next((u for u in db['users'] if u['username'] == req['created_by']), None)
        if creator:
            req['created_by_id'] = creator['id']
        else:
            req['created_by_id'] = None
        
        # Check if current user is creator
        req['is_creator'] = req.get('created_by_id') == user_id
        
        # Check if user already offered help
        req['already_offered'] = False
        if 'offers' in req and user_id:
            req['already_offered'] = any(offer.get('user_id') == user_id for offer in req['offers'])
    
    return jsonify({'requests': requests})

@app.route('/api/requests', methods=['POST'])
def create_request():
    if 'user_id' not in session:
        return jsonify({'error': 'Not logged in'}), 401
    
    data = request.json
    title = data.get('title', '').strip()
    description = data.get('description', '').strip()
    category = data.get('category', '').strip()
    
    if not title or not description or not category:
        return jsonify({'error': 'All fields required'}), 400
    
    db = load_database()
    user_id = session['user_id']
    
    user = next((u for u in db['users'] if u['id'] == user_id), None)
    if not user or user['credits'] < 1:
        return jsonify({'error': 'No credits'}), 400
    
    user['credits'] -= 1
    
    new_request = {
        'id': str(uuid.uuid4()),
        'title': title,
        'description': description,
        'category': category,
        'created_by': user['username'],
        'created_by_id': user_id,
        'created_at': datetime.now().isoformat(),
        'status': 'open',
        'offers': []
    }
    
    db['requests'].append(new_request)
    db['stats']['skill_exchanges'] += 1
    save_database(db)
    
    socketio.emit('new_request', new_request)
    return jsonify({'success': True, 'request': new_request})

@app.route('/api/requests/<request_id>/offer', methods=['POST'])
def offer_help(request_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Not logged in'}), 401
    
    db = load_database()
    user_id = session['user_id']
    
    # Check if user exists
    user = next((u for u in db['users'] if u['id'] == user_id), None)
    if not user:
        return jsonify({'error': 'User not found'}), 404
    
    # Find the request
    request_item = next((r for r in db['requests'] if r['id'] == request_id), None)
    if not request_item:
        return jsonify({'error': 'Request not found'}), 404
    
    # Check if user is the request creator
    if request_item.get('created_by_id') == user_id:
        return jsonify({'error': 'Cannot offer help to your own request'}), 400
    
    # Initialize offers array if not exists
    if 'offers' not in request_item:
        request_item['offers'] = []
    
    # Check if user already offered help
    if any(offer.get('user_id') == user_id for offer in request_item['offers']):
        return jsonify({'error': 'You already offered help for this request'}), 400
    
    # Add offer
    offer = {
        'id': str(uuid.uuid4()),
        'user_id': user_id,
        'username': user['username'],
        'message': request.json.get('message', 'I can help with this!'),
        'created_at': datetime.now().isoformat(),
        'status': 'pending'
    }
    
    request_item['offers'].append(offer)
    
    # Update user stats
    user['helps_given'] = user.get('helps_given', 0) + 1
    
    # Update request status
    if request_item.get('status') == 'open':
        request_item['status'] = 'offer_received'
    
    save_database(db)
    
    # Notify via socket
    socketio.emit('offer_made', {
        'request_id': request_id,
        'offer': offer,
        'request_title': request_item['title']
    })
    
    return jsonify({'success': True, 'offer': offer})

@app.route('/api/user')
def get_user():
    if 'user_id' not in session:
        return jsonify({'error': 'Not logged in'}), 401
    
    db = load_database()
    user = next((u for u in db['users'] if u['id'] == session['user_id']), None)
    
    if not user:
        return jsonify({'error': 'User not found'}), 404
    
    user_data = user.copy()
    user_data.pop('password', None)
    return jsonify({'user': user_data})

@app.route('/api/stats')
def get_stats():
    db = load_database()
    return jsonify(db['stats'])

# ========== HTML PAGE ROUTES ==========

@app.route('/')
def home():
    return render_template('index.html')

@app.route('/dashboard')
def dashboard():
    if 'user_id' not in session:
        return redirect('/')
    return render_template('dashboard.html')

# ========== ERROR HANDLERS ==========

@app.errorhandler(404)
def not_found(error):
    return jsonify({'error': 'Not found'}), 404

@app.errorhandler(500)
def internal_error(error):
    return jsonify({'error': 'Internal server error'}), 500

# ========== MAIN ==========

if __name__ == '__main__':
    init_database()
    port = int(os.environ.get('PORT', 5000))
    socketio.run(app, host='0.0.0.0', port=port, debug=False, allow_unsafe_werkzeug=True)