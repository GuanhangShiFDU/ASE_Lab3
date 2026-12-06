rewrite ^/(?:api|order|order-query)(/.*)$ $1 break;
proxy_pass http://$service;
proxy_connect_timeout 2s;
proxy_read_timeout 5s;
