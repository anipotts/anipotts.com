---
title: quantercise
subtitle: a quant practice app that started with my own interview prep
description: A quant interview practice product I started in 2024. The existing customer site remains live while I develop a universal successor; its free beta has billing disabled and customer migration is still in progress.
year: "2024 - present"
category: product
role: Founder and Engineer
duration: "2024 - present"
status: live
kind: project
public_state: featured
homepage_placement: work
catalog_group: past
homepage_order: 100
card_copy: a place to practice quant problems, work on mental math, and write Python
detail_path: /work/quantercise
preview_media:
  kind: image
  src: /images/work/loops/quantercise.svg
  alt: a bell curve made of green math symbols, with long flat tails
identity:
  logo_src: /images/brand/quantercise-legacy-icon.png
  logo_alt: quantercise
sort_order: 100
link_live: https://quantercise.com
tags: [React, TypeScript, Cloudflare Workers, D1, Drizzle, Stripe, Python]
technical:
  - title: Existing Customer Site
    content: The current customer application uses Vite and React for the interface, a Hono API on Cloudflare Workers, and Cloudflare D1 with Drizzle for data. Stripe supports subscriptions and webhooks.
  - title: Existing Practice Workflow
    content: The customer application includes quant problems, server-side answer specifications, Python coding practice, math rendering and progress tracking.
  - title: Existing Editor and Math Rendering
    content: CodeMirror supports Python editing, and KaTeX renders mathematical notation in the practice interface.
  - title: Successor Beta
    content: The universal successor is available as a free beta with billing disabled. Full customer feature parity, migration and distribution remain in progress.
---

Quantercise is a quant interview practice product I started in 2024. The existing customer site remains live while I develop a universal successor.

The successor beta is free, with billing disabled. Customer migration and full feature parity are still in progress. The technical details below describe the existing customer application separately from that beta.
