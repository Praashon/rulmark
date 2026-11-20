import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          exclude: ['src/app/highlighting/useZKeyMachine.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'dom',
          include: ['src/app/highlighting/useZKeyMachine.test.ts'],
          environment: 'jsdom',
        },
      },
    ],
  },
});
