export default {
  serverExternalPackages: ['pg'],
  // رفع تقارير لحد ١٠ ميغا (الفحص الفعلي بـ lib/reports.ts)
  experimental: { serverActions: { bodySizeLimit: '11mb' } },
  async headers() {
    return [{
      source: '/p/:path*',   // رابط العيلة سرّي
      headers: [
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }];
  },
};
