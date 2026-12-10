# Application boundary

Application use cases may depend on domain contracts. Current areas:
catalog, reading, library, authoring, export, and pwa ports/use cases.
Application code must not import React or browser/storage APIs directly;
those belong behind ports implemented in infrastructure.
