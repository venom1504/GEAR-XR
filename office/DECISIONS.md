# Project scope
The team is developing the mouse viewer. The human atlas is on hold. Review changes on prototype before promoting them to the main site.

# Measured expression and prediction
Keep measured RNA separate from imputed values. Passing a file or ID check establishes consistency with that source. A prediction benchmark tests how well a method estimates held-out measurements. Neither establishes biological truth.

# MERFISH cell counts
The ABCA-2 mouse viewer uses 1,035,684 cells with registered coordinates and region assignments. The raw expression matrix includes additional cells. ABCA-1 and ABCA-2 are separate specimens. Verify counts against each release before using them in a report.

# Projection weights
The prototype accepts decimal PCA weights from −1 through 1. Both NMF options use 0 through 1. Binary Gene Count uses an unweighted list. The PCA option applies supplied weights without training new components.

# Operational decisions
The office can route jobs to an idle computer with explicit permission for that check and flag failed checks. People decide on deployments, source data changes, new access and compute limits. The office never deploys or rewrites the atlas.
