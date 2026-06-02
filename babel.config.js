module.exports = function (api) {
  api.cache(true)
  const isProd = process.env.NODE_ENV === 'production'
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      [
        'module-resolver',
        {
          root: ['./src'],
          alias: { '@': './src' },
        },
      ],
      ...(isProd ? [['transform-remove-console']] : []),
    ],
  }
}
