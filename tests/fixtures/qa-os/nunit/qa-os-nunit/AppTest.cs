using NUnit.Framework;

namespace Fixture;

public class AppTest
{
    [Test]
    public void AddsTwoNumbers()
    {
        Assert.That(1 + 1, Is.EqualTo(2));
    }
}
