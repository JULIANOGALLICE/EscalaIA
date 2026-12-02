const path = require('path');

module.exports = {
  apps: [
    {
      name: 'escala-ia',
      script: './server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 3007,
        DB_PATH: process.env.DB_PATH || path.resolve(__dirname, '../escala-ia-data/cartorio_escala.db'),
      },
    },
  ],
};

