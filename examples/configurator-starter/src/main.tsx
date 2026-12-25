// SPDX-License-Identifier: Apache-2.0
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createOsnova } from '@osnova-cpq/client'
import { Configurator } from './Configurator'
import { createSampleFetch, SAMPLE_CATALOG_ID } from './sampleTransport'

const params = new URLSearchParams(location.search)
const api = params.get('api')
const key = params.get('key')
const catalogId = params.get('catalog') ?? SAMPLE_CATALOG_ID
const region = params.get('region') ?? 'EU'
const currency = params.get('currency') ?? 'EUR'

const liveMode = Boolean(api && key)
const osnova = liveMode
  ? createOsnova({ baseUrl: api!, apiKey: key! })
  : createOsnova({ baseUrl: 'https://sample.example.invalid', fetch: createSampleFetch() })

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      {!liveMode && (
        <p role="note">
          Running in static sample mode against <code>sample/catalog.json</code> and{' '}
          <code>sample/evaluate-reply.json</code>. Pass <code>?api=...&amp;key=osn_pk_...&amp;catalog=...</code> for
          live evaluation.
        </p>
      )}
      <Configurator osnova={osnova} catalogId={catalogId} region={region} currency={currency} />
    </StrictMode>,
  )
}
