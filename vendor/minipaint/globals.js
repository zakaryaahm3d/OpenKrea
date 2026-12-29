// Upstream uses webpack's ProvidePlugin for the jQuery controls.
import jquery from 'jquery'
import '@fontsource-variable/inter/index.css'
import './studio.css'
import { installCanvasFilter } from '../../src/tools/canvas-filter-polyfill.js'

installCanvasFilter()

window.$ = window.jQuery = jquery
