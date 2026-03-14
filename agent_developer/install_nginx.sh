set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NGINX_CONF="$SCRIPT_DIR/nginx.conf"
NGINX_DEST="/etc/nginx/conf.d/django_app.conf"
BACKUP_DIR="/etc/nginx/conf.d/backup"

echo "=========================================="
echo "Installing Nginx Configuration"
echo "=========================================="

# Check if nginx is installed
if ! command -v nginx &> /dev/null; then
    echo " Nginx is not installed. Please install it first:"
    echo "   sudo yum install nginx  # For RHEL/CentOS"
    echo "   sudo apt install nginx  # For Debian/Ubuntu"
    exit 1
fi

# Check if source config exists
if [ ! -f "$NGINX_CONF" ]; then
    echo "Source nginx.conf not found at: $NGINX_CONF"
    exit 1
fi

# Create backup directory
mkdir -p "$BACKUP_DIR"

# Backup existing config if present
if [ -f "$NGINX_DEST" ]; then
    BACKUP_FILE="$BACKUP_DIR/django_app.conf.backup.$(date +%s)"
    echo "Backing up existing config to: $BACKUP_FILE"
    cp "$NGINX_DEST" "$BACKUP_FILE"
fi

# Copy new config
echo "Installing nginx configuration..."
cp "$NGINX_CONF" "$NGINX_DEST"
chmod 644 "$NGINX_DEST"
echo "Configuration installed to: $NGINX_DEST"

# Test nginx configuration
echo "Testing nginx configuration..."
if nginx -t 2>&1 | grep -q "successful"; then
    echo "Nginx configuration test passed"
else
    echo "Nginx configuration test failed"
    exit 1
fi

# Restart nginx
echo "Restarting nginx service..."
systemctl restart nginx
sleep 2

# Verify nginx is running
if systemctl is-active --quiet nginx; then
    echo "Nginx restarted successfully"
else
    echo "Nginx failed to start"
    exit 1
fi

# Check listening ports
echo ""
echo "=========================================="
echo "Installation Complete!"
echo "=========================================="
echo ""
echo "Django app listening on:"
echo "  http://localhost:8080"
echo ""
echo "Media files available at:"
echo "  http://localhost:8080/media/protected/"
echo ""
echo "Configuration file:"
echo "  $NGINX_DEST"
echo ""
echo "Logs:"
echo "  Access: /var/log/nginx/django_access.log"
echo "  Error:  /var/log/nginx/django_error.log"
echo ""
echo "To verify upload path:"
echo "  ls -la /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/"
echo ""
