def test_numbers_glued_to_their_unit_are_read() -> None:
    from paprish_pipeline.extract.build import numbers_in

    assert {25.0, 2.0} <= numbers_in("a 25cm 2 PV tile")
    assert 1.2 in numbers_in("about 1.2mW of power")
    assert numbers_in("5 Mbps") == {5.0}
