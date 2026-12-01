import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@jh/core', '@jh/db'],
};

export default config;
