# Nginx Configuration for Agent Developer

This directory contains optimized Nginx configuration for the Agent Developer Django application with support for large file uploads and load balancing.

## Files

- **nginx.conf** - Main Nginx configuration file
- **install_nginx.sh** - Automated installation script
- **README.md** - This file

## Quick Setup

### Option 1: Automated Installation (Recommended)

```bash
cd /home/sysadmin/Desktop/code/agent_developer
sudo bash install_nginx.sh
```

### Option 2: Manual Installation

```bash
# Copy configuration
sudo cp /home/sysadmin/Desktop/code/agent_developer/nginx.conf /etc/nginx/conf.d/django_app.conf

# Test configuration
sudo nginx -t

# Restart Nginx
sudo systemctl restart nginx
```

## Configuration Details

### Features

✅ **Large File Uploads**
- Supports up to 100MB file uploads
- Optimized buffering for document uploads
- Chunked upload support

✅ **Performance**
- Connection pooling to Django servers
- Gzip compression enabled
- TCP optimizations (tcp_nopush, tcp_nodelay)
- Static file caching (30 days)

✅ **Security**
- Security headers (X-Frame-Options, CSP)
- Deny access to sensitive files (.env, .git, .py)
- Rate limiting on uploads

✅ **Load Balancing**
- Primary: localhost:8000 (weight=5)
- Backup: localhost:8001, localhost:8002
- Automatic failover with 30s timeout

### Key Settings

```nginx
# File Upload
client_max_body_size 100M;
client_body_timeout 60s;

# Timeouts for Large Files
proxy_send_timeout 120s;
proxy_read_timeout 120s;

# Media Path
/media/protected/ → /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/

# Listen Port
8080 (to avoid conflicts with Ollama on 11434)
```

## Verify Installation

### Check Nginx Status
```bash
sudo systemctl status nginx
sudo nginx -t
```

### Check Listening Ports
```bash
sudo lsof -i :8080
```

### View Logs
```bash
# Real-time access logs
sudo tail -f /var/log/nginx/django_access.log

# Real-time error logs
sudo tail -f /var/log/nginx/django_error.log
```

### Test Upload Endpoint
```bash
# Check if Django is accessible via Nginx
curl http://localhost:8080/health/

# Check media files directory
ls -la /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/documents/
```

## Troubleshooting

### Port Already in Use

If port 8080 is already in use, edit `nginx.conf`:
```nginx
listen 8080;  # Change to different port
```

### Permission Denied

If you get permission errors:
```bash
# Check permissions on mediafiles
ls -la /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/

# Fix permissions if needed
chmod 777 /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/
chmod 777 /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/documents/
```

### Upload Still Failing

1. **Check Nginx is running:**
   ```bash
   sudo systemctl status nginx
   ```

2. **Check Django backend:**
   ```bash
   curl http://localhost:8000/health/
   ```

3. **Check mediafiles path:**
   ```bash
   ls -la /home/sysadmin/Desktop/code/agent_developer/app/mediafiles/
   ```

4. **View error logs:**
   ```bash
   sudo tail -50 /var/log/nginx/django_error.log
   ```

## Configuration for Production

For production, consider:

1. **Enable HTTPS:**
   - Add SSL certificate paths
   - Redirect HTTP to HTTPS

2. **Rate Limiting:**
   ```nginx
   limit_req_zone $binary_remote_addr zone=upload_limit:10m rate=10r/s;
   location /document/upload/ {
       limit_req zone=upload_limit burst=20 nodelay;
   }
   ```

3. **Real IP (if behind proxy):**
   ```nginx
   set_real_ip_from 10.0.0.0/8;
   real_ip_header X-Forwarded-For;
   ```

4. **Monitoring:**
   - Configure log rotation with logrotate
   - Set up monitoring alerts

## Support

For issues:
1. Check `/var/log/nginx/django_error.log`
2. Run `sudo nginx -t` to validate config
3. Review this README's troubleshooting section

## References

- [Nginx Documentation](http://nginx.org/en/docs/)
- [Django + Nginx Setup](https://docs.djangoproject.com/en/stable/howto/deployment/wsgi/uwsgi/)
