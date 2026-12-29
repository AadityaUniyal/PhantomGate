"""PhantomGate static analyzer: reads package archives as data and reports risky code patterns.

It never installs, imports or executes package code, and never writes package files to disk.
"""

__version__ = "0.1.0"
ENGINE_VERSION = "static-2026.12.29"  # the date the rules last changed
USER_AGENT = f"phantomgate-analyzer/{__version__}"
