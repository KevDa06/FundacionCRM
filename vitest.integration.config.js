import { defineConfig } from 'vitest/config';

export default defineConfig({
    envDir: false,
    test: {
        fileParallelism: false,
        environment: 'node',
        include: ['tests/integration/**/*.test.js'],
        testTimeout: 30000,
        hookTimeout: 30000
    }
});
