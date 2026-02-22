const { createClient } = require('redis');
const Logger = require('../utils/Logger');

const redisHost = process.env.REDIS_HOST || 'redis';
const client = createClient({ url: `redis://${redisHost}:6379` });

client.on('error', (err) => Logger.error('Redis Client Error', err));

(async () => {
    if (!client.isOpen) await client.connect();
})();

module.exports = client;