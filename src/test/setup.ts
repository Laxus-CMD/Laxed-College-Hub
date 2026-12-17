import '@testing-library/jest-dom/vitest'
import { configure, cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Pages load when first opened, which can take over the usual second while every test file runs at once.
configure({ asyncUtilTimeout: 5000 })

afterEach(() => {
  cleanup()
})
